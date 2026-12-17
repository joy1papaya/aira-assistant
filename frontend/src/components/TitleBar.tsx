interface TitleBarProps {
  name: string;
  version: string;
}

export default function TitleBar({ name, version }: TitleBarProps) {
  return (
    <header className="title-bar">
      <div className="title-bar__brand">
        <span className="title-bar__mark" aria-hidden="true" />
        <span className="title-bar__name">{name}</span>
      </div>
      <span className="version-badge" aria-label={`Version ${version}`}>
        v{version}
      </span>
    </header>
  );
}
