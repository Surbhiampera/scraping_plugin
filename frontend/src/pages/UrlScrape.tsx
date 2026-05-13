import { useEffect, useState, useRef } from 'react'
import axios from 'axios'
import { Col, Row, Input, Textarea, Button, H2, Label, Card } from '../components/UI'

const API = 'http://localhost:4000/api'


function ProgressBar({ pct }: { pct: number }) {
  return (
    <div style={{ background: '#e2e8f0', borderRadius: 999, height: 8, overflow: 'hidden' }}>
      <div
        style={{
          background: 'linear-gradient(90deg, #3b82f6, #06b6d4)',
          height: '100%',
          borderRadius: 999,
          width: `${pct}%`,
          transition: 'width 0.5s ease',
        }}
      />
    </div>
  )
}

function Badge({ children, bg, color }: { children: React.ReactNode; bg: string; color: string }) {
  return (
    <span
      style={{
        background: bg,
        color,
        padding: '3px 10px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
      }}
    >
      {children}
    </span>
  )
}

function SignalTag({ signal }: { signal: string }) {
  return (
    <span
      style={{
        background: '#f1f5f9',
        color: '#475569',
        padding: '2px 8px',
        borderRadius: 6,
        fontSize: 11,
        fontFamily: "'JetBrains Mono', monospace",
        border: '1px solid #e2e8f0',
      }}
    >
      {signal}
    </span>
  )
}

export function UrlScrape() {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState<any>(null)
  const [error, setError] = useState<string>('')

  // Crawl status polling
  const [crawlStatus, setCrawlStatus] = useState<any>(null)
  const pollRef = useRef<any>(null)

  // Advanced mode
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [selectors, setSelectors] = useState<Record<string, string>>({ title: 'h1', description: 'p' })
  const [maxPages, setMaxPages] = useState(30)
  const [maxDepth, setMaxDepth] = useState(2)
  const [sameOriginOnly, setSameOriginOnly] = useState(true)
  const [delayMs, setDelayMs] = useState(0)
  const [advResult, setAdvResult] = useState<any>(null)
  const [advLoading, setAdvLoading] = useState(false)

  function startPolling() {
    if (pollRef.current) return
    pollRef.current = setInterval(async () => {
      try {
        const { data } = await axios.get(`${API}/crawl/status`)
        setCrawlStatus(data)
        if (data.status !== 'running') {
          clearInterval(pollRef.current)
          pollRef.current = null
        }
      } catch {}
    }, 2000)
  }

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current) }, [])

  async function handleSmartScrape() {
    if (!url) return
    setLoading(true)
    setError('')
    setPreview(null)
    setCrawlStatus(null)
    try {
      const { data } = await axios.post(`${API}/scrape/smart/start`, { url })
      setPreview(data)
      startPolling()
    } catch (e: any) {
      setError(e?.response?.data?.error || e.message || 'Failed to start smart scrape')
    } finally {
      setLoading(false)
    }
  }

  async function handleStop() {
    try { await axios.post(`${API}/crawl/stop`) } catch {}
  }

  async function handleAdvancedScrape() {
    setAdvLoading(true)
    try {
      const { data } = await axios.post(`${API}/scrape/crawl/start`, {
        url,
        selectors,
        maxPages,
        maxDepth,
        sameOriginOnly,
        delayMs,
      })
      setAdvResult(data)
      startPolling()
    } catch (e: any) {
      setAdvResult({ error: e?.response?.data?.error || e.message })
    } finally {
      setAdvLoading(false)
    }
  }

  const isRunning = crawlStatus?.status === 'running'
  const progressPct =
    crawlStatus?.pagesVisited && (crawlStatus.pagesVisited + (crawlStatus.queueLength || 0)) > 0
      ? Math.round((crawlStatus.pagesVisited / (crawlStatus.pagesVisited + crawlStatus.queueLength)) * 100)
      : 0

  return (
    <Col gap={20}>
      <H2>URL Scraping</H2>

      {/* ─── URL INPUT ─── */}
      <Col gap={8}>
        <Label>Website URL</Label>
        <Row gap={8}>
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com — paste any website URL"
            style={{ flex: 1, fontSize: 15, padding: '10px 12px' }}
            onKeyDown={(e) => { if (e.key === 'Enter' && url && !loading) handleSmartScrape() }}
          />
          {url && (
            <button
              onClick={() => { setUrl(''); setPreview(null); setError(''); setCrawlStatus(null) }}
              title="Clear URL"
              style={{
                width: 32, height: 32, borderRadius: 6, border: '1px solid #cbd5e1',
                background: '#f1f5f9', cursor: 'pointer', display: 'flex',
                alignItems: 'center', justifyContent: 'center', fontSize: 16,
              }}
            >
              ×
            </button>
          )}
        </Row>
      </Col>

      {/* ─── MAIN ACTION ─── */}
      <Row gap={12}>
        <button
          onClick={handleSmartScrape}
          disabled={!url || loading}
          style={{
            padding: '12px 28px', borderRadius: 8, border: 'none',
            background: loading ? '#93c5fd' : 'linear-gradient(135deg, #3b82f6, #2563eb)',
            color: '#fff', cursor: !url || loading ? 'not-allowed' : 'pointer',
            fontWeight: 700, fontSize: 15, boxShadow: '0 2px 8px rgba(59,130,246,0.3)',
            transition: 'all 0.2s',
          }}
        >
          {loading ? 'Analyzing...' : 'Smart Scrape Site'}
        </button>
        <span style={{ color: '#64748b', fontSize: 13 }}>
          Auto-detects site type • Crawls all pages • Extracts everything
        </span>
      </Row>

      {error && (
        <div style={{ color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5', padding: 10, borderRadius: 8 }}>
          {error}
        </div>
      )}

      {/* ─── PREVIEW RESULT ─── */}
      {preview && (
        <Col gap={16}>
          {/* Blocked / Access Denied Warning */}
          {preview.blocked?.blocked && (
            <Card style={{ borderLeft: '4px solid #ef4444', background: '#fef2f2' }}>
              <Col gap={8}>
                <Row gap={8}>
                  <span style={{ fontSize: 20 }}>🛡️</span>
                  <div style={{ fontWeight: 700, fontSize: 15, color: '#dc2626' }}>Access Denied — Bot Protection Detected</div>
                </Row>
                <div style={{ color: '#991b1b', fontSize: 13 }}>
                  This site blocked scraping{preview.blocked.provider && preview.blocked.provider !== 'unknown' ? ` using ${preview.blocked.provider}` : ''}.
                  Stealth retries were attempted but the block persisted.
                </div>
                <div style={{ fontSize: 12, color: '#7f1d1d', fontFamily: "'JetBrains Mono', monospace" }}>
                  Reason: {preview.blocked.reason}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                  💡 Tips: Try using a proxy, a different IP, or adding cookies/auth headers via Advanced Settings.
                </div>
              </Col>
            </Card>
          )}

          {/* Classification Card */}
          <Card style={{ borderLeft: `4px solid ${preview.blocked?.blocked ? '#f59e0b' : '#3b82f6'}` }}>
            <Col gap={12}>
              <Row gap={12}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{preview.domain}</div>
                  <div style={{ color: '#64748b', fontSize: 13 }}>{preview.meta?.title}</div>
                </div>
              </Row>

              <Row gap={8}>
                <Badge bg="#eef2ff" color="#4338ca">
                  {preview.classification?.siteType}
                </Badge>
                <Badge bg="#ecfdf5" color="#065f46">
                  {preview.classification?.pageType}
                </Badge>
                {preview.classification?.industryType && preview.classification.industryType !== 'general' && (
                  <Badge bg="#fef3c7" color="#92400e">
                    {preview.classification.industryType}
                  </Badge>
                )}
                {(() => {
                  const pct = Math.round((preview.classification?.confidence || 0) * 100);
                  const bg = pct >= 75 ? '#dcfce7' : pct >= 40 ? '#fefce8' : '#fee2e2';
                  const fg = pct >= 75 ? '#166534' : pct >= 40 ? '#854d0e' : '#991b1b';
                  return <Badge bg={bg} color={fg}>{pct}% confidence</Badge>;
                })()}
                {preview.hasPlugin && <Badge bg="#faf5ff" color="#7c3aed">Plugin available</Badge>}
              </Row>

              {/* Detection Signals */}
              {preview.classification?.signals?.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, color: '#64748b', fontWeight: 500, marginBottom: 4 }}>Detection Signals</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {preview.classification.signals.map((s: string, i: number) => (
                      <SignalTag key={i} signal={s} />
                    ))}
                  </div>
                </div>
              )}

              {/* Industry Signals */}
              {preview.classification?.industrySignals?.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, color: '#64748b', fontWeight: 500, marginBottom: 4 }}>Industry Signals</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {preview.classification.industrySignals.map((s: string, i: number) => (
                      <SignalTag key={i} signal={s} />
                    ))}
                  </div>
                </div>
              )}
            </Col>
          </Card>

          {/* Tech Stack */}
          {preview.techStack?.length > 0 && (
            <Card>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>Tech Stack Detected</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {preview.techStack.map((t: string) => (
                  <Badge key={t} bg="#f0fdf4" color="#166534">{t}</Badge>
                ))}
              </div>
            </Card>
          )}

          {/* Hierarchy */}
          {(preview.hierarchy?.breadcrumbs?.length > 0 || preview.hierarchy?.headingTree?.length > 0) && (
            <Card>
              <Col gap={8}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Content Hierarchy</div>
                {preview.hierarchy.breadcrumbs.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 2 }}>Breadcrumbs</div>
                    <div style={{ fontSize: 13 }}>
                      {preview.hierarchy.breadcrumbs.map((b: any, i: number) => (
                        <span key={i}>
                          {i > 0 && ' › '}
                          {b.url ? <a href={b.url} target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'none' }}>{b.name}</a> : b.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {preview.hierarchy.headingTree.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 2 }}>Page Headings</div>
                    <div style={{ fontSize: 13, fontFamily: 'monospace', lineHeight: 1.5 }}>
                      {renderHeadingTree(preview.hierarchy.headingTree, 0)}
                    </div>
                  </div>
                )}
              </Col>
            </Card>
          )}

        </Col>
      )}

      {/* ─── LIVE CRAWL PROGRESS ─── */}
      {crawlStatus && (
        <Card style={{ borderLeft: `4px solid ${isRunning ? '#22c55e' : '#3b82f6'}` }}>
          <Col gap={10}>
            <Row gap={8}>
              <div style={{
                width: 10, height: 10, borderRadius: '50%',
                background: isRunning ? '#22c55e' : '#3b82f6',
                animation: isRunning ? 'pulse-dot 1.5s ease-in-out infinite' : 'none',
              }} />
              <span style={{ fontWeight: 600, textTransform: 'uppercase', fontSize: 13, color: isRunning ? '#22c55e' : '#3b82f6' }}>
                {crawlStatus.status}
              </span>
              <div style={{ flex: 1 }} />
              {isRunning && (
                <button
                  onClick={handleStop}
                  style={{
                    padding: '6px 14px', borderRadius: 6, border: '1px solid #ef4444',
                    background: '#ef4444', color: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 12,
                  }}
                >
                  Stop
                </button>
              )}
            </Row>

            {isRunning && <ProgressBar pct={progressPct} />}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              <div style={{ background: '#f8fafc', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>Pages</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#2563eb' }}>{crawlStatus.pagesVisited}</div>
              </div>
              <div style={{ background: '#f8fafc', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>Links</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#0891b2' }}>{crawlStatus.linksDiscovered}</div>
              </div>
              <div style={{ background: '#f8fafc', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>Queue</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>{crawlStatus.queueLength}</div>
              </div>
              <div style={{ background: '#f8fafc', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#64748b' }}>Errors</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: crawlStatus.errorsCount > 0 ? '#ef4444' : '#0f172a' }}>
                  {crawlStatus.errorsCount}
                </div>
              </div>
              <div style={{ background: '#fffbeb', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#92400e' }}>Images</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#f59e0b' }}>{crawlStatus.imagesFound ?? 0}</div>
              </div>
              <div style={{ background: '#ecfdf5', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#065f46' }}>Prices</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#10b981' }}>{crawlStatus.pricesFound ?? 0}</div>
              </div>
              <div style={{ background: '#f5f3ff', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#5b21b6' }}>Products</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#8b5cf6' }}>{crawlStatus.productsFound ?? 0}</div>
              </div>
              <div style={{ background: '#ecfeff', padding: '6px 10px', borderRadius: 6 }}>
                <div style={{ fontSize: 11, color: '#155e75' }}>API / JSON-LD</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#06b6d4' }}>{(crawlStatus.apiResponsesCaptured ?? 0) + (crawlStatus.jsonLdFound ?? 0)}</div>
              </div>
            </div>

            {crawlStatus.lastVisitedUrl && (
              <div style={{ fontSize: 12, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Last: <span style={{ color: '#334155', fontFamily: 'monospace' }}>{crawlStatus.lastVisitedUrl}</span>
              </div>
            )}

            {crawlStatus.status === 'completed' && (
              <div style={{ background: '#ecfdf5', color: '#065f46', padding: 8, borderRadius: 6, fontSize: 13, fontWeight: 500 }}>
                Crawl completed — {crawlStatus.pagesVisited} pages scraped. View results in the Data Viewer tab.
              </div>
            )}
          </Col>
        </Card>
      )}

      {/* ─── ADVANCED MODE ─── */}
      <div>
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: '#64748b', fontSize: 13, fontWeight: 500, padding: 0,
            display: 'flex', alignItems: 'center', gap: 4,
          }}
        >
          {showAdvanced ? '▾' : '▸'} Advanced Settings (manual selectors & crawl options)
        </button>

        {showAdvanced && (
          <Card style={{ marginTop: 8, background: '#fafafa' }}>
            <Col gap={12}>
              <Col gap={8}>
                <Label>CSS Selectors (JSON)</Label>
                <Textarea
                  rows={4}
                  value={JSON.stringify(selectors, null, 2)}
                  onChange={(e) => { try { setSelectors(JSON.parse(e.target.value)) } catch {} }}
                  style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}
                />
              </Col>

              <Row gap={12}>
                <Col>
                  <Label>Max Pages</Label>
                  <Input type="number" value={maxPages} onChange={(e) => setMaxPages(Number(e.target.value))} />
                </Col>
                <Col>
                  <Label>Max Depth</Label>
                  <Input type="number" value={maxDepth} onChange={(e) => setMaxDepth(Number(e.target.value))} />
                </Col>
                <Col>
                  <Label>Delay (ms)</Label>
                  <Input type="number" value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))} />
                </Col>
                <Col>
                  <Label>Same Origin</Label>
                  <Row><input type="checkbox" checked={sameOriginOnly} onChange={(e) => setSameOriginOnly(e.target.checked)} /></Row>
                </Col>
              </Row>

              <Row gap={12}>
                <Button onClick={handleAdvancedScrape} disabled={!url || advLoading}>
                  {advLoading ? 'Starting...' : 'Start Advanced Crawl'}
                </Button>
              </Row>

              {advResult && (
                <pre style={{ maxHeight: 200, overflow: 'auto', fontSize: 12, background: '#0f172a', color: '#e2e8f0', padding: 10, borderRadius: 6 }}>
                  {JSON.stringify(advResult, null, 2)}
                </pre>
              )}
            </Col>
          </Card>
        )}
      </div>

      <style>{`
        @keyframes pulse-dot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(1.3); }
        }
      `}</style>
    </Col>
  )
}

function renderHeadingTree(nodes: any[], depth: number): React.ReactNode {
  return nodes.map((n: any, i: number) => (
    <div key={i}>
      <span style={{ color: '#94a3b8' }}>{'  '.repeat(depth)}{depth > 0 ? '└─ ' : ''}</span>
      <span style={{ color: n.level === 1 ? '#0f172a' : '#475569', fontWeight: n.level <= 2 ? 600 : 400 }}>
        H{n.level}: {n.text}
      </span>
      {n.children?.length > 0 && renderHeadingTree(n.children, depth + 1)}
    </div>
  ))
}
