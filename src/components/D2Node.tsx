import React, { memo } from 'react';
import { Handle, Position, NodeProps } from 'reactflow';

const D2Node = ({ data, selected, id }: NodeProps) => {
  const { label, icon, shape, fill, stroke, parentId, isParent } = data;

  const renderShape = () => {
    const fillStyle = fill || (isParent ? 'rgba(225, 245, 254, 0.4)' : '#ffffff');
    const strokeStyle = stroke || (selected ? '#3b82f6' : '#cbd5e1');
    const strokeWidth = selected ? 3 : 2;

    switch (shape) {
      case 'cylinder':
        return (
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 overflow-visible">
            <ellipse cx="50" cy="15" rx="50" ry="15" fill={fillStyle} stroke={strokeStyle} strokeWidth={strokeWidth} />
            <path
              d="M 0,15 L 0,85 A 50,15 0 0,0 100,85 L 100,15"
              fill={fillStyle}
              stroke={strokeStyle}
              strokeWidth={strokeWidth}
            />
            <ellipse cx="50" cy="15" rx="50" ry="15" fill="none" stroke={strokeStyle} strokeWidth={strokeWidth} />
          </svg>
        );
      case 'hexagon':
        return (
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 overflow-visible">
            <path
              d="M 25,0 L 75,0 L 100,50 L 75,100 L 25,100 L 0,50 Z"
              fill={fillStyle}
              stroke={strokeStyle}
              strokeWidth={strokeWidth}
            />
          </svg>
        );
      case 'package':
        return (
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 overflow-visible">
            <path
              d="M 0,15 L 0,5 L 30,5 L 35,15 L 100,15 L 100,100 L 0,100 Z"
              fill={fillStyle}
              stroke={strokeStyle}
              strokeWidth={strokeWidth}
            />
          </svg>
        );
      default: // rectangle
        return (
          <div 
            className={`absolute inset-0 rounded-md border-2 ${!parentId && !shape ? 'shadow-sm' : ''}`}
            style={{ 
              backgroundColor: fillStyle, 
              borderColor: strokeStyle,
              borderWidth: strokeWidth
            }}
          />
        );
    }
  };

  return (
    <div className={`relative w-full h-full flex flex-col items-center justify-center p-2 group transition-all`}>
      {renderShape()}
      
      {/* Container Label (Above the box) */}
      {isParent && (
        <div className="absolute -top-6 left-0 right-0 text-center text-xs font-bold text-slate-800 pointer-events-none">
          {label}
        </div>
      )}
      
      {/* Multiple Handles for better routing */}
      <Handle type="target" position={Position.Top} className="w-1.5 h-1.5 !bg-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
      <Handle type="target" position={Position.Left} className="w-1.5 h-1.5 !bg-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
      <Handle type="source" position={Position.Right} className="w-1.5 h-1.5 !bg-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
      <Handle type="source" position={Position.Bottom} className="w-1.5 h-1.5 !bg-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
      
      <div className="relative z-10 flex flex-col items-center gap-1 pointer-events-none">
        {icon && (
          <img 
            src={icon} 
            alt={label} 
            className="w-6 h-6 object-contain"
            referrerPolicy="no-referrer"
          />
        )}
        {!isParent && (
          <div className="text-[10px] font-bold text-slate-800 text-center px-1 break-words leading-tight">
            {label}
          </div>
        )}
      </div>
    </div>
  );
};

export default memo(D2Node);
