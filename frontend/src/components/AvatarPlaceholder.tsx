interface AvatarPlaceholderProps {
  name: string;
}

/** Compact square avatar area. A real avatar image comes in a later milestone. */
export default function AvatarPlaceholder({ name }: AvatarPlaceholderProps) {
  const initial = name.trim().charAt(0).toUpperCase() || 'A';
  return (
    <div
      className="avatar-frame"
      role="img"
      aria-label={`${name} avatar placeholder`}
    >
      <div className="avatar-orbit" aria-hidden="true" />
      <div className="avatar-core" aria-hidden="true">
        <span className="avatar-initial">{initial}</span>
      </div>
      <span className="avatar-caption">Avatar placeholder</span>
    </div>
  );
}
