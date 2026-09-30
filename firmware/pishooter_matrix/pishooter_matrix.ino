/*
 * PiShooter matrix scanner
 * ---------------------
 * Reads the membrane switch matrix of an off-the-shelf soft-tip electronic
 * dartboard and reports hits to the Raspberry Pi over USB serial.
 *
 * How it works
 *   A soft-tip board's segments are switches on a two-layer membrane. Every
 *   segment connects one line of ribbon cable A to one line of ribbon cable B.
 *   We don't need to know which line is which: this sketch drives each line LOW
 *   in turn (all others pulled up) and looks for any other line that follows it.
 *   Each contact is reported as the pair of line indexes, e.g. "H 3 12".
 *   The PiShooter calibration wizard then learns which pair is which segment,
 *   so wiring order does not matter and no resistors or diodes are needed.
 *
 * Serial protocol (115200 baud, one message per line)
 *   READY pishooter-matrix <version> <lines>   sent on boot and in reply to '?'
 *   H <a> <b>                              contact between matrix lines a < b
 *   B <name>                               button pressed: up, down, select, undo...
 *                                          SELECT is multifunction (as on a G3): a tap sends
 *                                          "B select" on release, holding it sends "B select_hold"
 *   M                                      miss / bounce sensor fired with no hit
 *
 * Boards
 *   Raspberry Pi Pico / Pico 2 (recommended, needs the "Raspberry Pi Pico/RP2040"
 *   core by Earle Philhower), Arduino Mega 2560, Arduino Uno/Nano, Leonardo/Pro Micro.
 *   Edit the pin lists below to match your wiring.
 */

#include <Arduino.h>

#define FIRMWARE_VERSION "1.2"

struct ButtonDef { uint8_t pin; const char *name; const char *hold; };

// ------------------------------------------------------------------------------------------------
// Pin configuration. MATRIX_PINS: every ribbon-cable line from the dartboard membrane, any order.
// Unused entries are harmless (they simply never connect to anything).
// BUTTONS: momentary buttons wired between the pin and GND. A button with a hold name is
//          multifunction: tap = name (sent on release), hold = hold name (sent while held).
// MISS_PIN: optional vibration sensor module (e.g. SW-420) digital output; -1 to disable.
// ------------------------------------------------------------------------------------------------
#if defined(ARDUINO_ARCH_RP2040)
  // Raspberry Pi Pico / Pico 2: GP0..GP19 for the matrix (20 lines), GP20-22 + GP26 for buttons.
  const uint8_t MATRIX_PINS[] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19};
  #define HAS_BUTTONS
  const ButtonDef BUTTONS[] = {{20, "up", nullptr}, {21, "down", nullptr}, {22, "select", "select_hold"}, {26, "undo", nullptr}};
  // Miss sensor: set to 27 once a vibration sensor is wired to GP27. Off by default, because an
  // unconnected pin floats and would report phantom misses in the middle of a game.
  const int MISS_PIN = -1;
#elif defined(ARDUINO_AVR_MEGA2560)
  // Arduino Mega: D22..D41 for the matrix (20 lines), D2-D5 buttons.
  const uint8_t MATRIX_PINS[] = {22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41};
  #define HAS_BUTTONS
  const ButtonDef BUTTONS[] = {{2, "up", nullptr}, {3, "down", nullptr}, {4, "select", "select_hold"}, {5, "undo", nullptr}};
  const int MISS_PIN = -1;  // set to 6 once a vibration sensor is wired to D6 (off: a floating pin reports phantom misses)
#elif defined(ARDUINO_AVR_LEONARDO) || defined(ARDUINO_AVR_MICRO)
  // Leonardo / Pro Micro: 18 matrix lines, no spare pins for buttons (use Pi GPIO buttons instead).
  const uint8_t MATRIX_PINS[] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 15, 16, A0, A1, A2, A3};
  const int MISS_PIN = -1;
#else
  // Arduino Uno / Nano: D2..D12 + A0..A5 = 17 matrix lines. (D13 is avoided: its LED loads the pull-up.)
  // No spare pins for buttons: use Pi GPIO buttons or a USB numpad for NEXT/UNDO.
  const uint8_t MATRIX_PINS[] = {2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, A0, A1, A2, A3, A4, A5};
  const int MISS_PIN = -1;
#endif

const bool MISS_ACTIVE_HIGH = true;   // SW-420 style modules pull their output HIGH on vibration

// Timing (milliseconds unless noted)
const uint16_t SETTLE_US = 8;         // settle time after driving a line low
const uint16_t CONFIRM_US = 1500;    // a contact must stay closed this long (µs) to count; filters glitches
const uint16_t HIT_GAP_MS = 60;       // minimum time between two reported hits
const uint16_t RELEASE_MS = 40;       // a held contact must be open this long before it can re-trigger
const uint16_t BUTTON_DEBOUNCE_MS = 30;
const uint16_t HOLD_MS = 700;         // SELECT held this long = "select_hold" (back / game menu)
const uint16_t MISS_WINDOW_MS = 180;  // vibration without a hit inside this window = miss
const uint16_t MISS_HOLDOFF_MS = 600; // ignore further vibration after a miss/hit

// ------------------------------------------------------------------------------------------------
const uint8_t N = sizeof(MATRIX_PINS) / sizeof(MATRIX_PINS[0]);
#ifdef HAS_BUTTONS
const uint8_t NB = sizeof(BUTTONS) / sizeof(BUTTONS[0]);
#else
const ButtonDef *BUTTONS = nullptr;
const uint8_t NB = 0;
#endif
const uint8_t MAX_PAIRS = 6;
const uint8_t MAX_HELD = 6;

struct Pair { uint8_t a, b; };
struct Held { uint8_t a, b; uint32_t lastSeen; };

Held held[MAX_HELD];
uint8_t heldCount = 0;
Pair candidate = {255, 255};
uint32_t candidateSince = 0;
uint32_t lastHitMs = 0;

bool btnState[8];
bool btnHoldSent[8];
uint32_t btnChanged[8];

uint32_t missStart = 0;
uint32_t missHoldoff = 0;
bool missPrev = false;

// Scan every line pair. Returns the number of closed contacts found.
uint8_t scanMatrix(Pair *pairs) {
  uint8_t n = 0;
  for (uint8_t i = 0; i + 1 < N; i++) {
    pinMode(MATRIX_PINS[i], OUTPUT);
    digitalWrite(MATRIX_PINS[i], LOW);
    delayMicroseconds(SETTLE_US);
    for (uint8_t j = i + 1; j < N; j++) {
      if (digitalRead(MATRIX_PINS[j]) == LOW && n < MAX_PAIRS) {
        pairs[n].a = i;
        pairs[n].b = j;
        n++;
      }
    }
    pinMode(MATRIX_PINS[i], INPUT_PULLUP);
  }
  return n;
}

int findHeld(uint8_t a, uint8_t b) {
  for (uint8_t k = 0; k < heldCount; k++)
    if (held[k].a == a && held[k].b == b) return k;
  return -1;
}

void addHeld(uint8_t a, uint8_t b, uint32_t now) {
  if (heldCount < MAX_HELD) held[heldCount++] = {a, b, now};
}

void expireHeld(uint32_t now) {
  for (uint8_t k = 0; k < heldCount;) {
    if (now - held[k].lastSeen > RELEASE_MS) held[k] = held[--heldCount];
    else k++;
  }
}

void reportHit(uint8_t a, uint8_t b) {
  Serial.print("H ");
  Serial.print(a);
  Serial.print(' ');
  Serial.println(b);
}

void sendButton(const char *name) {
  Serial.print("B ");
  Serial.println(name);
}

void banner() {
  Serial.print("READY pishooter-matrix " FIRMWARE_VERSION " ");
  Serial.println(N);
}

void setup() {
  Serial.begin(115200);
  for (uint8_t i = 0; i < N; i++) pinMode(MATRIX_PINS[i], INPUT_PULLUP);
  for (uint8_t i = 0; i < NB; i++) {
    pinMode(BUTTONS[i].pin, INPUT_PULLUP);
    btnState[i] = false;
    btnHoldSent[i] = false;
    btnChanged[i] = 0;
  }
  if (MISS_PIN >= 0) pinMode(MISS_PIN, MISS_ACTIVE_HIGH ? INPUT : INPUT_PULLUP);
  delay(200);
  banner();
}

void loop() {
  uint32_t now = millis();

  // ---- host commands --------------------------------------------------------------------
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '?') banner();
  }

  // ---- dartboard matrix -------------------------------------------------------------------
  Pair pairs[MAX_PAIRS];
  uint8_t n = scanMatrix(pairs);
  Pair fresh = {255, 255};
  for (uint8_t k = 0; k < n; k++) {
    int h = findHeld(pairs[k].a, pairs[k].b);
    if (h >= 0) held[h].lastSeen = now;          // still pressed from an earlier hit
    else if (fresh.a == 255) fresh = pairs[k];    // first new contact wins
  }
  expireHeld(now);

  if (fresh.a != 255) {
    uint32_t us = micros();
    if (fresh.a != candidate.a || fresh.b != candidate.b) { candidate = fresh; candidateSince = us; }
    if (us - candidateSince >= CONFIRM_US && now - lastHitMs >= HIT_GAP_MS) {
      reportHit(fresh.a, fresh.b);
      addHeld(fresh.a, fresh.b, now);
      lastHitMs = now;
      candidate = {255, 255};
      missStart = 0;                 // this vibration was a hit, not a miss
      missHoldoff = now + MISS_HOLDOFF_MS;
    }
  } else {
    candidate = {255, 255};
  }

  // ---- buttons ----------------------------------------------------------------------------------
  for (uint8_t i = 0; i < NB; i++) {
    const ButtonDef &b = BUTTONS[i];
    bool down = digitalRead(b.pin) == LOW;
    if (down != btnState[i] && now - btnChanged[i] > BUTTON_DEBOUNCE_MS) {
      btnState[i] = down;
      btnChanged[i] = now;
      if (down) {
        btnHoldSent[i] = false;
        if (!b.hold) sendButton(b.name);            // plain button: act on press
      } else if (b.hold && !btnHoldSent[i]) {
        sendButton(b.name);                         // multifunction button tapped: act on release
      }
    }
    if (btnState[i] && b.hold && !btnHoldSent[i] && now - btnChanged[i] >= HOLD_MS) {
      sendButton(b.hold);                           // held: send once, ignore the release
      btnHoldSent[i] = true;
    }
  }

  // ---- miss sensor ------------------------------------------------------------------------------
  if (MISS_PIN >= 0) {
    bool v = digitalRead(MISS_PIN) == (MISS_ACTIVE_HIGH ? HIGH : LOW);
    if (v && !missPrev && now > missHoldoff && missStart == 0 && now - lastHitMs > MISS_WINDOW_MS) missStart = now;
    missPrev = v;
    if (missStart && now - missStart > MISS_WINDOW_MS) {
      // Vibration, but no segment registered inside the window: the dart missed the board.
      Serial.println("M");
      missStart = 0;
      missHoldoff = now + MISS_HOLDOFF_MS;
    }
  }
}
