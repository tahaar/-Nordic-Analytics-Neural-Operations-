import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";

type Container = {
  Id: string;
  Names?: string[];
  State?: string;
  Status?: string;
  Image?: string;
};

type Network = { Name?: string; Driver?: string };

type DockerInfo = {
  Containers?: number;
  ContainersRunning?: number;
  ContainersPaused?: number;
  ContainersStopped?: number;
  ServerVersion?: string;
};

function App() {
  const [containers, setContainers] = useState<Container[]>([]);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [info, setInfo] = useState<DockerInfo>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const [containerResponse, networkResponse, infoResponse] = await Promise.all([
        fetch("/control/api/containers"),
        fetch("/control/api/networks"),
        fetch("/control/api/info"),
      ]);
      if (!containerResponse.ok || !networkResponse.ok || !infoResponse.ok) {
        throw new Error("Docker API unavailable");
      }
      setContainers(await containerResponse.json());
      setNetworks(await networkResponse.json());
      setInfo(await infoResponse.json());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load Docker status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main>
      <header>
        <div>
          <p className="eyebrow">TAILNET OPERATIONS</p>
          <h1>OpenClaw Control Panel</h1>
        </div>
        <button onClick={() => void refresh()} disabled={loading}>
          {loading ? "Updating..." : "Refresh"}
        </button>
      </header>

      {error && <div className="alert">{error}</div>}

      <section className="metrics">
        <article><span>Running</span><strong>{info.ContainersRunning ?? "-"}</strong></article>
        <article><span>Total containers</span><strong>{info.Containers ?? "-"}</strong></article>
        <article><span>Stopped</span><strong>{info.ContainersStopped ?? "-"}</strong></article>
        <article><span>Docker</span><strong>{info.ServerVersion ?? "-"}</strong></article>
      </section>

      <section className="grid">
        <article className="panel">
          <h2>Active containers</h2>
          <div className="rows">
            {containers.map((container) => (
              <div className="row" key={container.Id}>
                <div>
                  <strong>{container.Names?.[0]?.replace("/", "") ?? container.Id.slice(0, 12)}</strong>
                  <span>{container.Image}</span>
                </div>
                <div className="state">
                  <i className={container.State === "running" ? "online" : ""} />
                  {container.Status}
                </div>
              </div>
            ))}
            {containers.length === 0 && <p className="muted">No containers returned.</p>}
          </div>
        </article>

        <article className="panel">
          <h2>Networks</h2>
          <div className="rows">
            {networks.map((network) => (
              <div className="row" key={network.Name}>
                <div><strong>{network.Name}</strong><span>{network.Driver}</span></div>
                <span className="badge">READ ONLY</span>
              </div>
            ))}
          </div>
          <h2 className="bot-heading">Bot access</h2>
          <p className="muted">OpenClaw can ask for container status and network names. It cannot create, stop or delete containers because Docker POST operations are disabled.</p>
        </article>
      </section>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
