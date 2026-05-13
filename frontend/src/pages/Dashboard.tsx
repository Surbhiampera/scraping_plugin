import { useEffect, useState } from "react";
import axios from "axios";
import { Card, Col, H2, Label, Row, Button } from "../components/UI";

function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function timeAgo(iso?: string) {
  if (!iso) return "-";
  const d = new Date(iso);
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const d2 = Math.floor(h / 24);
  if (s < 60) return `${s}s ago`;
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  return `${d2}d ago`;
}

function copyToClipboard(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {});
}

type PluginInfo = {
  domain: string;
  name: string;
  selectors: Record<string, string>;
};

const statusColors: Record<string, string> = {
  running: "#22c55e",
  idle: "#94a3b8",
  completed: "#3b82f6",
  failed: "#ef4444",
};

const statusBgColors: Record<string, string> = {
  running: "#f0fdf4",
  idle: "#f8fafc",
  completed: "#eff6ff",
  failed: "#fef2f2",
};

const pulseKeyframes = `
@keyframes pulse-dot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.5; transform: scale(1.3); }
}
`;

function StatCard({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div
      style={{
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
        borderRadius: 10,
        padding: "14px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 20,
          fontWeight: 700,
          color: color || "#0f172a",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {value}
      </div>
    </div>
  );
}

export function Dashboard() {
  const [status, setStatus] = useState<any>(null);
  const [recent, setRecent] = useState<any[]>([]);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [loadingStop, setLoadingStop] = useState(false);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const [{ data: s }, { data: d }, { data: p }] = await Promise.all([
          axios.get("http://localhost:4000/api/crawl/status"),
          axios.get("http://localhost:4000/api/data"),
          axios.get("http://localhost:4000/api/plugins"),
        ]);
        if (!mounted) return;
        setStatus(s);
        setRecent((d?.items || []).slice(0, 5));
        setPlugins(p?.items || []);
      } catch {}
    };
    load();
    const t = setInterval(load, 2000);
    return () => {
      mounted = false;
      clearInterval(t);
    };
  }, []);

  async function stop() {
    setLoadingStop(true);
    try {
      await axios.post("http://localhost:4000/api/crawl/stop");
    } catch {}
    setLoadingStop(false);
  }

  const isRunning = status?.status === "running";
  const currentStatus = status?.status || "idle";
  const dotColor = statusColors[currentStatus] || "#94a3b8";
  const progressPct =
    status?.pagesVisited && (status.pagesVisited + (status.queueLength || 0)) > 0
      ? Math.round((status.pagesVisited / (status.pagesVisited + status.queueLength)) * 100)
      : 0;

  return (
    <Col gap={20}>
      <style>{pulseKeyframes}</style>

      {/* ─── LIVE CRAWL STATUS ─── */}
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <H2>Live Crawl Status</H2>
          <div
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              background: dotColor,
              animation: isRunning ? "pulse-dot 1.5s ease-in-out infinite" : "none",
              flexShrink: 0,
            }}
          />
          <span
            style={{
              fontSize: 13,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: 0.5,
              color: dotColor,
              background: statusBgColors[currentStatus] || "#f8fafc",
              padding: "3px 10px",
              borderRadius: 999,
              border: `1px solid ${dotColor}33`,
            }}
          >
            {currentStatus}
          </span>
        </div>

        <Card>
          <Col gap={16}>
            {/* Progress bar */}
            {isRunning && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: "#64748b" }}>Crawl Progress</span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: "#3b82f6" }}>{progressPct}%</span>
                </div>
                <div style={{ background: "#e2e8f0", borderRadius: 999, height: 8, overflow: "hidden" }}>
                  <div
                    style={{
                      background: "linear-gradient(90deg, #3b82f6, #06b6d4)",
                      height: "100%",
                      borderRadius: 999,
                      width: `${progressPct}%`,
                      transition: "width 0.5s ease",
                    }}
                  />
                </div>
              </div>
            )}

            {/* Stats grid */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, 1fr)",
                gap: 12,
              }}
            >
              <StatCard label="Domain" value={status?.domain || "—"} />
              <StatCard label="Pages Visited" value={status?.pagesVisited ?? 0} color="#2563eb" />
              <StatCard label="Links Discovered" value={status?.linksDiscovered ?? 0} color="#0891b2" />
              <StatCard label="Queue Length" value={status?.queueLength ?? 0} />
              <StatCard label="Elapsed Time" value={fmtTime(status?.elapsedSec || 0)} />
              <StatCard label="Errors" value={status?.errorsCount ?? 0} color={(status?.errorsCount ?? 0) > 0 ? "#ef4444" : "#0f172a"} />
              <StatCard label="Images Found" value={status?.imagesFound ?? 0} color="#f59e0b" />
              <StatCard label="Prices Found" value={status?.pricesFound ?? 0} color="#10b981" />
              <StatCard label="Products Found" value={status?.productsFound ?? 0} color="#8b5cf6" />
              <StatCard label="API Captured" value={status?.apiResponsesCaptured ?? 0} color="#06b6d4" />
              <StatCard label="JSON-LD Found" value={status?.jsonLdFound ?? 0} color="#ec4899" />
              <StatCard label="Progress" value={isRunning ? `${progressPct}%` : "—"} color="#8b5cf6" />
            </div>

            {/* Last visited URL */}
            <div
              style={{
                background: "#f1f5f9",
                borderRadius: 8,
                padding: "10px 14px",
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              <span style={{ fontSize: 12, color: "#64748b", fontWeight: 500, whiteSpace: "nowrap" }}>Last Visited:</span>
              <span
                style={{
                  fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                  fontSize: 13,
                  color: "#334155",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  flex: 1,
                }}
              >
                {status?.lastVisitedUrl || "—"}
              </span>
              {status?.lastVisitedUrl && (
                <button
                  onClick={() => copyToClipboard(status.lastVisitedUrl)}
                  title="Copy URL"
                  style={{
                    background: "#e2e8f0",
                    border: "1px solid #cbd5e1",
                    borderRadius: 6,
                    padding: "4px 8px",
                    cursor: "pointer",
                    fontSize: 12,
                    color: "#475569",
                  }}
                >
                  Copy
                </button>
              )}
            </div>

            {/* Stop button */}
            <Row gap={12}>
              <button
                onClick={stop}
                disabled={!isRunning || loadingStop}
                style={{
                  padding: "10px 20px",
                  borderRadius: 8,
                  border: isRunning ? "1px solid #ef4444" : "1px solid #cbd5e1",
                  background: isRunning ? "#ef4444" : "#e2e8f0",
                  color: isRunning ? "#fff" : "#94a3b8",
                  cursor: isRunning ? "pointer" : "not-allowed",
                  fontWeight: 600,
                  fontSize: 14,
                  transition: "all 0.2s",
                }}
              >
                {loadingStop ? "Stopping..." : "Stop Crawl"}
              </button>
            </Row>
          </Col>
        </Card>
      </div>

      {/* ─── RECENTLY SCRAPED ─── */}
      <div>
        <H2>Recently Scraped (latest 5)</H2>
        <Col gap={10}>
          {recent.length === 0 && (
            <Card>
              <div style={{ color: "#94a3b8", textAlign: "center", padding: 20 }}>
                No data scraped yet. Start a crawl to see results here.
              </div>
            </Card>
          )}
          {recent.map((it) => {
            const pageType = it?.data?.pageType || (Array.isArray(it?.data) ? "array" : typeof it?.data);
            return (
              <Card key={it._id} style={{ borderLeft: "3px solid #3b82f6" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <span
                    style={{
                      background: "#eef2ff",
                      color: "#4338ca",
                      padding: "3px 10px",
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {it.website}
                  </span>
                  <span
                    style={{
                      background: "#f0fdfa",
                      color: "#0f766e",
                      padding: "3px 10px",
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 500,
                    }}
                  >
                    {pageType}
                  </span>
                  <span style={{ fontSize: 12, color: "#94a3b8" }}>{timeAgo(it.createdAt)}</span>
                  <div style={{ flex: 1 }} />
                  <span style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace" }}>{it._id?.slice(-8)}</span>
                </div>
                <a
                  href={it.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    color: "#2563eb",
                    textDecoration: "none",
                    fontSize: 13,
                    display: "block",
                    marginTop: 6,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "100%",
                  }}
                >
                  {it.url}
                </a>
              </Card>
            );
          })}
        </Col>
      </div>

      {/* ─── AVAILABLE PLUGINS ─── */}
      <div>
        <H2>Available Plugins</H2>
        {plugins.length === 0 ? (
          <Card>
            <div style={{ color: "#94a3b8", textAlign: "center", padding: 20 }}>
              No plugins detected. Add plugin scrapers to <code style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: 4 }}>src/plugins/&lt;domain&gt;/scraper.ts</code>
            </div>
          </Card>
        ) : (
          <Col gap={10}>
            {plugins.map((p) => (
              <Card key={p.domain} style={{ borderLeft: "3px solid #8b5cf6" }}>
                <Col gap={8}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ fontSize: 16, fontWeight: 700, color: "#0f172a" }}>{p.name}</span>
                    <span
                      style={{
                        background: "#faf5ff",
                        color: "#7c3aed",
                        padding: "3px 10px",
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 500,
                        border: "1px solid #e9d5ff",
                      }}
                    >
                      {p.domain}
                    </span>
                  </div>
                  {Object.keys(p.selectors || {}).length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                      <span style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>Selectors:</span>
                      {Object.entries(p.selectors).map(([key, val]) => (
                        <span
                          key={key}
                          title={`${key}: ${val}`}
                          style={{
                            background: "#f1f5f9",
                            color: "#475569",
                            padding: "2px 8px",
                            borderRadius: 6,
                            fontSize: 11,
                            fontFamily: "'JetBrains Mono', monospace",
                            border: "1px solid #e2e8f0",
                          }}
                        >
                          {key}={val}
                        </span>
                      ))}
                    </div>
                  )}
                </Col>
              </Card>
            ))}
          </Col>
        )}
      </div>
    </Col>
  );
}
