/**
 * แผนที่สินทรัพย์ 3D ที่ปั้นและเรนเดอร์ด้วย Blender 5.2 LTS (Cycles PBR / .glb)
 * ครอบคลุมครบทุกเกมในแคตตาล็อก (42 เกม 100%)
 */

export interface GameBlenderAssetSpec {
  /** สไปรต์ 3D เด่นประจำเกม (ใช้ทั้งแถบหัวเกมและตัวเกม) */
  emblem: string;
  /** ภาพปก 3D จาก Blender (สำหรับเกมใหม่ที่ยังไม่มีภาพ .webp เดิม) */
  blenderCover?: string;
  /** ป้ายระบุรูปแบบ 3D ที่ใช้ในเกม */
  modeLabel: 'Blender GLB 3D' | 'Blender PBR 3D';
}

const B = '/images/games/blender';

export const GAME_BLENDER_ASSETS: Record<string, GameBlenderAssetSpec> = {
  // 4 เกมใหม่สไตล์ Poki (ทักษะ + ดวลเพื่อน + 3D)
  'cyber-duel-2p': {
    emblem: `${B}/duel_puck.png`,
    blenderCover: `${B}/cover_cyber_duel_2p.png`,
    modeLabel: 'Blender PBR 3D',
  },
  'tunnel-rush-3d': {
    emblem: `${B}/tunnel_ship_sprite.png`,
    blenderCover: `${B}/cover_tunnel_rush_3d.png`,
    modeLabel: 'Blender GLB 3D',
  },
  'cyber-2048': {
    emblem: `${B}/merge_chip_4.png`,
    blenderCover: `${B}/cover_cyber_2048.png`,
    modeLabel: 'Blender PBR 3D',
  },
  'hook-swing': {
    emblem: `${B}/hook_hero.png`,
    blenderCover: `${B}/cover_hook_swing.png`,
    modeLabel: 'Blender PBR 3D',
  },

  // เกม 3D & Canvas ที่มีโมเดล/สไปรต์ Blender เดิม + เพิ่มใหม่
  'algorithm-runner-3d': { emblem: `${B}/goal_flag_3d.png`, modeLabel: 'Blender GLB 3D' },
  'cyber-racer': { emblem: `${B}/racer_car_player.png`, modeLabel: 'Blender PBR 3D' },
  'bomb-collector': { emblem: `${B}/collector_bot.png`, modeLabel: 'Blender PBR 3D' },
  'obstacle-dodge': { emblem: `${B}/dodge_runner.png`, modeLabel: 'Blender PBR 3D' },
  'pc-builder': { emblem: `${B}/pc_gpu.png`, modeLabel: 'Blender PBR 3D' },
  'space-treasure': { emblem: `${B}/space_station.png`, modeLabel: 'Blender PBR 3D' },
  maze: { emblem: `${B}/gold_star_3d.png`, modeLabel: 'Blender PBR 3D' },

  // เกมที่อัปเกรดด้วยสไปรต์ Blender 5.2 ใหม่ทั้งหมด
  snake: { emblem: `${B}/snake_head.png`, modeLabel: 'Blender PBR 3D' },
  bug: { emblem: `${B}/bug_beetle.png`, modeLabel: 'Blender PBR 3D' },
  'claw-platformer': { emblem: `${B}/claw_lobster.png`, modeLabel: 'Blender PBR 3D' },
  'cyber-shield': { emblem: `${B}/shield_firewall.png`, modeLabel: 'Blender PBR 3D' },
  'device-match': { emblem: `${B}/pc_monitor.png`, modeLabel: 'Blender PBR 3D' },
  mouse: { emblem: `${B}/pc_mouse.png`, modeLabel: 'Blender PBR 3D' },
  keyboard: { emblem: `${B}/pc_keyboard.png`, modeLabel: 'Blender PBR 3D' },
  'quick-answer': { emblem: `${B}/prop_lightning_quiz.png`, modeLabel: 'Blender PBR 3D' },
  'file-organizer': { emblem: `${B}/prop_folder_3d.png`, modeLabel: 'Blender PBR 3D' },
  'coding-studio': { emblem: `${B}/prop_code_laptop.png`, modeLabel: 'Blender PBR 3D' },
  'robot-maker': { emblem: `${B}/prop_robot_head.png`, modeLabel: 'Blender PBR 3D' },
  algorithm: { emblem: `${B}/prop_algo_blocks.png`, modeLabel: 'Blender PBR 3D' },
  'step-sort': { emblem: `${B}/prop_algo_blocks.png`, modeLabel: 'Blender PBR 3D' },
  binary: { emblem: `${B}/prop_binary_cube.png`, modeLabel: 'Blender PBR 3D' },
  memory: { emblem: `${B}/prop_memory_card.png`, modeLabel: 'Blender PBR 3D' },
  pattern: { emblem: `${B}/prop_pattern_prism.png`, modeLabel: 'Blender PBR 3D' },
  safety: { emblem: `${B}/shield_firewall.png`, modeLabel: 'Blender PBR 3D' },
  'cyber-cop': { emblem: `${B}/shield_firewall.png`, modeLabel: 'Blender PBR 3D' },
  'pixel-art': { emblem: `${B}/prop_pixel_palette.png`, modeLabel: 'Blender PBR 3D' },
  'color-code-pixel': { emblem: `${B}/prop_pixel_palette.png`, modeLabel: 'Blender PBR 3D' },
  'pixel-logic': { emblem: `${B}/prop_pixel_palette.png`, modeLabel: 'Blender PBR 3D' },
  'logic-gates': { emblem: `${B}/prop_logic_gate.png`, modeLabel: 'Blender PBR 3D' },
  'tech-system': { emblem: `${B}/prop_tech_gears.png`, modeLabel: 'Blender PBR 3D' },
  'sorting-dash': { emblem: `${B}/prop_tech_gears.png`, modeLabel: 'Blender PBR 3D' },
  'search-smart': { emblem: `${B}/prop_magnifier_3d.png`, modeLabel: 'Blender PBR 3D' },
  'spot-diff': { emblem: `${B}/prop_magnifier_3d.png`, modeLabel: 'Blender PBR 3D' },
  'ct-board': { emblem: `${B}/prop_board_dice.png`, modeLabel: 'Blender PBR 3D' },
  'flowchart-bingo': { emblem: `${B}/prop_board_dice.png`, modeLabel: 'Blender PBR 3D' },
  tycoon: { emblem: `${B}/prop_city_tower.png`, modeLabel: 'Blender PBR 3D' },
  'digital-city-quest': { emblem: `${B}/prop_city_tower.png`, modeLabel: 'Blender PBR 3D' },
  'situation-reaction': { emblem: `${B}/prop_lightning_quiz.png`, modeLabel: 'Blender PBR 3D' },
  'stroop-color': { emblem: `${B}/prop_brain_stroop.png`, modeLabel: 'Blender PBR 3D' },
  'pour-sort': { emblem: `${B}/prop_potion_flask.png`, modeLabel: 'Blender PBR 3D' },
  'electronics-101': { emblem: `${B}/prop_circuit_led.png`, modeLabel: 'Blender PBR 3D' },
};

export const getGameBlenderAsset = (gameId: string): GameBlenderAssetSpec =>
  GAME_BLENDER_ASSETS[gameId] || {
    emblem: `${B}/gold_star_3d.png`,
    modeLabel: 'Blender PBR 3D',
  };
