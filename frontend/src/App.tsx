import AvatarPlaceholder from './components/AvatarPlaceholder';
import ChatPanel from './components/ChatPanel';
import StatusIndicator from './components/StatusIndicator';
import TitleBar from './components/TitleBar';
import { useAppInfo } from './hooks/useAppInfo';
import { useBackendStatus } from './hooks/useBackendStatus';

export default function App() {
  const info = useAppInfo();
  const status = useBackendStatus();

  if (!window.aira) {
    return (
      <div className="app app--centered">
        <p className="fallback-text">Open this window through Electron to start {info?.name ?? 'the app'}.</p>
      </div>
    );
  }

  if (!info) return null;

  return (
    <div className="app">
      <TitleBar name={info.name} version={info.version} />
      <main className="dashboard">
        <section className="identity-card" aria-label="Application">
          <AvatarPlaceholder name={info.name} />
          <div className="identity-text">
            <h1 className="app-name">{info.name}</h1>
            <p className="app-subtitle">Local desktop assistant</p>
          </div>
          <StatusIndicator status={status} />
        </section>
        <ChatPanel name={info.name} status={status} />
      </main>
    </div>
  );
}
