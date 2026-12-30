import { useRef, type CSSProperties, type MouseEvent, type ReactNode } from "react";

interface Props {
  className: string;
  style: CSSProperties;
  onClose: () => void;
  children: ReactNode;
}

export function DialogBackdrop({ className, style, onClose, children }: Props) {
  const pressStartedHere = useRef(false);

  const onMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    pressStartedHere.current = e.target === e.currentTarget;
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (pressStartedHere.current && e.target === e.currentTarget) onClose();
    pressStartedHere.current = false;
  };

  return (
    <div className={className} style={style} onMouseDown={onMouseDown} onClick={onClick}>
      {children}
    </div>
  );
}
