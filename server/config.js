/**
 * Game configuration constants.
 */

module.exports = {
  // ── Room ──────────────────────────────────
  ROOM_CODE_LENGTH: 4,
  // Exclude easily confused characters: 0/O, 1/I/l
  ROOM_CODE_CHARS: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  MAX_PLAYERS_PER_ROOM: 6,
  ACTIVE_PLAYER_COUNT: 3,
  READY_TIMEOUT_MS: 60000,

  // ── Deck / Dealing ────────────────────────
  CARDS_PER_HAND: 17,
  KITTY_SIZE: 3,
  LANDLORD_HAND_SIZE: 20,

  // ── Trick Validation ──────────────────────
  MIN_STRAIGHT_LENGTH: 5,       // 顺子最少5张
  MIN_CONSECUTIVE_PAIRS: 3,     // 连对最少3对(6张)
  MIN_AIRPLANE_TRIPLETS: 2,     // 飞机最少2连三(6张)

  // ── Bidding ───────────────────────────────
  MAX_BID: 3,
  BID_MULTIPLIER: { 1: 1, 2: 2, 3: 3 },

  // ── Timing (milliseconds) ─────────────────
  BID_TIMEOUT_MS: 20000,        // 叫地主超时（默认pass）
  PLAY_TIMEOUT_MS: 30000,       // 出牌超时（默认pass）
  ROUND_END_DISPLAY_MS: 10000,  // 结算展示时间
  RECONNECT_GRACE_MS: 30000,    // 断线重连宽限期
  BOT_TURN_DELAY_MS: 1200,     // 机器人思考延迟

  // ── Scoring ───────────────────────────────
  ROCKET_DOUBLES: true,         // 火箭使分数翻倍
  BOMB_DOUBLES: true,           // 每个炸弹使分数翻倍
  SPRING_DOUBLES: true,         // 春天使分数翻倍

  // ── Trick Type Enum ───────────────────────
  TRICK_TYPES: {
    SINGLE:             'SINGLE',
    PAIR:               'PAIR',
    TRIPLE:             'TRIPLE',
    TRIPLE_ONE:         'TRIPLE_ONE',
    TRIPLE_TWO:         'TRIPLE_TWO',
    STRAIGHT:           'STRAIGHT',
    CONSECUTIVE_PAIRS:  'CONSECUTIVE_PAIRS',
    AIRPLANE:           'AIRPLANE',
    AIRPLANE_ONE:       'AIRPLANE_ONE',
    AIRPLANE_TWO:       'AIRPLANE_TWO',
    BOMB:               'BOMB',
    ROCKET:             'ROCKET',
    QUAD_TWO_SINGLES:   'QUAD_TWO_SINGLES',
    QUAD_TWO_PAIRS:     'QUAD_TWO_PAIRS',
  },

  // ── Game Phase Enum ───────────────────────
  PHASES: {
    WAITING:    'WAITING',
    READY:      'READY',
    DEALING:    'DEALING',
    BIDDING:    'BIDDING',
    PLAYING:    'PLAYING',
    ROUND_END:  'ROUND_END',
  },
};
