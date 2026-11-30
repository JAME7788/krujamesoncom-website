import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ageTierLabel, type AgeTier } from '../../data/gameLessons';

const TIERS: AgeTier[] = ['lower', 'upper', 'middle'];

export const LogicGameHeader: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div className="game-topbar">
    <Link to="/games" className="game-back">
      <ArrowLeft size={16} /> กลับหน้าเกม
    </Link>
    <div>
      <h2>{title}</h2>
      <p className="lp-subtitle">{subtitle}</p>
    </div>
  </div>
);

export const TierTabs: React.FC<{ tier: AgeTier; onChange: (tier: AgeTier) => void }> = ({ tier, onChange }) => (
  <div className="lp-tiers" role="tablist" aria-label="เลือกระดับชั้น">
    {TIERS.map((item) => (
      <button
        key={item}
        type="button"
        role="tab"
        aria-selected={item === tier}
        className={`lp-tier ${item === tier ? 'active' : ''}`}
        onClick={() => onChange(item)}
      >
        {ageTierLabel[item]}
      </button>
    ))}
  </div>
);

export const LevelDots: React.FC<{ total: number; current: number; done: ReadonlySet<number>; label: string }> = ({
  total, current, done, label,
}) => (
  <div className="lp-progress" aria-label={`${label} ${current + 1} จาก ${total}`}>
    <span>{label} {current + 1}/{total}</span>
    {Array.from({ length: total }, (_, i) => (
      <span key={i} className={`lp-dot ${done.has(i) ? 'done' : i === current ? 'current' : ''}`} />
    ))}
  </div>
);

export const Stars: React.FC<{ value: number; max?: number }> = ({ value, max = 3 }) => (
  <span className="lp-stars" aria-label={`ได้ ${value} ดาว จาก ${max}`}>
    {'★'.repeat(value)}{'☆'.repeat(Math.max(0, max - value))}
  </span>
);
