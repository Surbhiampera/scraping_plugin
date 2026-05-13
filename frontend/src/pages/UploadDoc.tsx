import { useState } from 'react'
import axios from 'axios'
import { Col, Row, Card, H2, Label } from '../components/UI'

const API = 'http://localhost:4000/api'

type AnalysisState = 'idle' | 'analyzing' | 'analyzed' | 'error'

function Badge({ children, bg, color }: { children: React.ReactNode; bg: string; color: string }) {
  return (
    <span style={{ background: bg, color, padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600 }}>
      {children}
    </span>
  )
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span style={{
      background: '#f1f5f9', color: '#475569', padding: '2px 8px', borderRadius: 6,
      fontSize: 11, fontFamily: "'JetBrains Mono', monospace", border: '1px solid #e2e8f0',
    }}>
      {children}
    </span>
  )
}

export function UploadDoc() {
  const [file, setFile] = useState<File | null>(null)
  const [state, setState] = useState<AnalysisState>('idle')
  const [analysis, setAnalysis] = useState<any>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  async function handleAnalyze() {
    if (!file) return
    setState('analyzing')
    setError('')
    setAnalysis(null)
    setCopied(false)
    try {
      const fd = new FormData()
      fd.append('file', file)
      // Never auto-trigger from this page — the user must paste the URL into URL Scraping
      fd.append('autoTrigger', 'false')
      const { data } = await axios.post(`${API}/documents/analyze`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setAnalysis(data)
      setState('analyzed')
    } catch (e: any) {
      setError(e?.response?.data?.error || e.message || 'Analysis failed')
      setState('error')
    }
  }

  function getDetectedBaseUrl(): { url: string; domain: string; confidence: number } | null {
    const top = analysis?.websiteCandidates?.[0]
    if (top) {
      try {
        const u = new URL(top.url)
        const baseUrl = `${u.protocol}//${u.hostname}`
        return {
          url: baseUrl,
          domain: top.domain || u.hostname.replace(/^www\./, ''),
          confidence: top.score ?? 0,
        }
      } catch {}
    }
    const firstUrl = analysis?.entities?.urls?.[0]
    if (firstUrl) {
      try {
        const u = new URL(firstUrl)
        return {
          url: `${u.protocol}//${u.hostname}`,
          domain: u.hostname.replace(/^www\./, ''),
          confidence: 0,
        }
      } catch {}
    }
    return null
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }

  const cls = analysis?.classification
  const entities = analysis?.entities
  const candidates = analysis?.websiteCandidates || []
  const detected = analysis ? getDetectedBaseUrl() : null

  return (
    <Col gap={16}>
      <H2>Document Upload & Analysis</H2>

      {/* ─── FILE PICKER ─── */}
      <Card>
        <Col gap={12}>
          <Label>Upload a document (PDF, Excel, CSV, Text)</Label>
          <Row gap={12}>
            <input
              type="file"
              accept=".pdf,.xlsx,.xls,.csv,.txt,.md,.json"
              onChange={(e) => { setFile(e.target.files?.[0] || null); setState('idle'); setAnalysis(null); setError('') }}
              style={{ fontSize: 14 }}
            />
          </Row>

          <Row gap={8}>
            <button
              onClick={handleAnalyze}
              disabled={!file || state === 'analyzing'}
              style={{
                padding: '12px 28px', borderRadius: 8, border: 'none',
                background: state === 'analyzing' ? '#93c5fd' : 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
                color: '#fff', cursor: !file || state === 'analyzing' ? 'not-allowed' : 'pointer',
                fontWeight: 700, fontSize: 15, boxShadow: '0 2px 8px rgba(139,92,246,0.3)',
              }}
            >
              {state === 'analyzing' ? 'Analyzing...' : 'Analyze Document'}
            </button>
            <span style={{ color: '#64748b', fontSize: 13 }}>
              Detects which website / brand the document refers to and returns its base URL.
            </span>
          </Row>
        </Col>
      </Card>

      {error && (
        <div style={{ color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5', padding: 10, borderRadius: 8 }}>
          {error}
        </div>
      )}

      {/* ─── ANALYSIS RESULTS ─── */}
      {analysis && (
        <Col gap={12}>
          {/* ─── DETECTED BASE URL (primary output) ─── */}
          {detected ? (
            <Card style={{ borderLeft: '4px solid #22c55e', background: '#f0fdf4' }}>
              <Col gap={10}>
                <div style={{ fontWeight: 700, fontSize: 15, color: '#166534' }}>
                  ✅ Detected Website
                </div>
                <div style={{ fontSize: 13, color: '#334155' }}>
                  This document refers to <strong>{detected.domain}</strong>
                  {detected.confidence > 0 && <span style={{ color: '#64748b' }}> (confidence score: {detected.confidence})</span>}.
                </div>
                <Row gap={8}>
                  <input
                    readOnly
                    value={detected.url}
                    onFocus={(e) => e.currentTarget.select()}
                    style={{
                      flex: 1, padding: '10px 12px', borderRadius: 6,
                      border: '1px solid #86efac', background: '#fff',
                      fontFamily: "'JetBrains Mono', monospace", fontSize: 14, color: '#0f172a',
                    }}
                  />
                  <button
                    onClick={() => copyUrl(detected.url)}
                    style={{
                      padding: '10px 20px', borderRadius: 6, border: 'none',
                      background: copied ? '#16a34a' : '#22c55e',
                      color: '#fff', cursor: 'pointer', fontWeight: 700, fontSize: 13,
                      minWidth: 110,
                    }}
                  >
                    {copied ? '✓ Copied' : 'Copy URL'}
                  </button>
                </Row>
                <div style={{ fontSize: 12, color: '#475569' }}>
                  👉 Paste this link into the <strong>URL Scraping</strong> section to start scraping.
                </div>
              </Col>
            </Card>
          ) : (
            <Card style={{ borderLeft: '4px solid #f59e0b', background: '#fffbeb' }}>
              <div style={{ fontSize: 13, color: '#92400e' }}>
                ⚠️ Could not confidently identify a website or brand from this document.
                Try uploading a document that mentions a brand name or contains links.
              </div>
            </Card>
          )}

          {/* Summary */}
          <Card style={{ borderLeft: '4px solid #8b5cf6' }}>
            <Col gap={8}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>Analysis Summary</div>
              <div style={{ fontSize: 13, color: '#334155' }}>{analysis.summary}</div>
            </Col>
          </Card>

          {/* Classification */}
          {cls && (
            <Card>
              <Col gap={10}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Industry Classification</div>
                <Row gap={8}>
                  <Badge bg="#f5f3ff" color="#7c3aed">{cls.industryType}</Badge>
                  <Badge bg="#ecfdf5" color="#065f46">{Math.round(cls.confidence * 100)}% confidence</Badge>
                </Row>
                {cls.signals?.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {cls.signals.map((s: string, i: number) => <Chip key={i}>{s}</Chip>)}
                  </div>
                )}
              </Col>
            </Card>
          )}

          {/* Extracted Entities */}
          {entities && (
            <Card>
              <Col gap={10}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Extracted Entities</div>

                {entities.brands?.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Brands</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {entities.brands.map((b: string) => <Badge key={b} bg="#fef3c7" color="#92400e">{b}</Badge>)}
                    </div>
                  </div>
                )}

                {entities.categories?.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Categories</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {entities.categories.map((c: string) => <Badge key={c} bg="#e0e7ff" color="#3730a3">{c}</Badge>)}
                    </div>
                  </div>
                )}

                {entities.urls?.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>URLs Found ({entities.urls.length})</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 120, overflow: 'auto' }}>
                      {entities.urls.slice(0, 10).map((u: string) => (
                        <a key={u} href={u} target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontSize: 12, textDecoration: 'none' }}>{u}</a>
                      ))}
                      {entities.urls.length > 10 && <span style={{ color: '#94a3b8', fontSize: 11 }}>+{entities.urls.length - 10} more</span>}
                    </div>
                  </div>
                )}

                {entities.productCodes?.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Product Codes</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {entities.productCodes.map((c: string) => <Chip key={c}>{c}</Chip>)}
                    </div>
                  </div>
                )}

                {entities.emails?.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>Emails</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {entities.emails.slice(0, 5).map((e: string) => <Chip key={e}>{e}</Chip>)}
                    </div>
                  </div>
                )}
              </Col>
            </Card>
          )}

          {/* Website Candidates (read-only — no scrape buttons) */}
          {candidates.length > 0 && (
            <Card>
              <Col gap={10}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>All Website Candidates</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  Ranked by confidence. Copy any URL and paste it into <strong>URL Scraping</strong> to scrape.
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                        <th style={{ textAlign: 'left', padding: '8px 12px', color: '#64748b', fontWeight: 600 }}>Domain</th>
                        <th style={{ textAlign: 'center', padding: '8px 12px', color: '#64748b', fontWeight: 600 }}>Score</th>
                        <th style={{ textAlign: 'left', padding: '8px 12px', color: '#64748b', fontWeight: 600 }}>Reasons</th>
                        <th style={{ textAlign: 'center', padding: '8px 12px', color: '#64748b', fontWeight: 600 }}>Copy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {candidates.map((c: any, i: number) => (
                        <tr key={i} style={{ borderBottom: '1px solid #f1f5f9', background: i === 0 ? '#faf5ff' : undefined }}>
                          <td style={{ padding: '8px 12px' }}>
                            <a href={c.url} target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'none', fontWeight: 500 }}>
                              {c.domain}
                            </a>
                          </td>
                          <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                            <span style={{ background: '#ecfdf5', color: '#065f46', padding: '2px 8px', borderRadius: 999, fontWeight: 700 }}>
                              {c.score}
                            </span>
                          </td>
                          <td style={{ padding: '8px 12px' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                              {c.reasons.map((r: string) => <Chip key={r}>{r}</Chip>)}
                            </div>
                          </td>
                          <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                            <button
                              onClick={() => copyUrl(c.url)}
                              style={{
                                padding: '5px 14px', borderRadius: 6, border: '1px solid #cbd5e1',
                                background: '#fff', color: '#334155', cursor: 'pointer',
                                fontWeight: 600, fontSize: 12,
                              }}
                            >
                              Copy
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Col>
            </Card>
          )}
        </Col>
      )}
    </Col>
  )
}
