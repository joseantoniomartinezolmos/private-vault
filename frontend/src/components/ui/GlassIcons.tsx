import React from 'react';
import './GlassIcons.css';

export interface GlassIconsItem {
  id: string;
  icon: React.ReactNode;
  color: string;
  label: string;
  customClass?: string;
}

export interface GlassIconsProps {
  items: GlassIconsItem[];
  activeId?: string;
  onSelect?: (id: string) => void;
  className?: string;
}

const gradientMapping: Record<string, string> = {
  cyan: 'linear-gradient(135deg, #00C4A7, #008f7a)',
  lime: 'linear-gradient(135deg, #C0D838, #8ea31f)',
  orange: 'linear-gradient(135deg, #f97316, #ea580c)',
  purple: 'linear-gradient(135deg, #a855f7, #7e22ce)',
  emerald: 'linear-gradient(135deg, #10b981, #047857)',
  blue: 'linear-gradient(135deg, #3b82f6, #1d4ed8)',
  shield: 'linear-gradient(135deg, #64748b, #334155)',
};

export const GlassIcons: React.FC<GlassIconsProps> = ({
  items,
  activeId,
  onSelect,
  className = '',
}) => {
  const getBackgroundStyle = (color: string): React.CSSProperties => {
    if (gradientMapping[color]) {
      return { background: gradientMapping[color] };
    }
    return { background: color };
  };

  return (
    <div className={`glass-icons-container ${className}`}>
      {items.map((item) => {
        const isActive = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect?.(item.id)}
            className={`glass-icon-btn ${isActive ? 'glass-icon-btn-active' : ''} ${item.customClass || ''}`}
            aria-label={item.label}
            title={item.label}
          >
            <span className="glass-icon-btn__back" style={getBackgroundStyle(item.color)} />
            <span className="glass-icon-btn__front">
              <span className="glass-icon-btn__icon" aria-hidden="true">
                {item.icon}
              </span>
            </span>
            <span className="glass-icon-btn__label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default GlassIcons;
