import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { Col, Row, Card, H2, Input, Button, Label } from '../components/UI'

function timeAgo(iso?: string) {
  if (!iso) return '-'
  const d = new Date(iso)
  const s = Math.floor((Date.now() - d.getTime()) / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  const d2 = Math.floor(h / 24)
  if (s < 60) return `${s}s ago`
  if (m < 60) return `${m}m ago`
  if (h < 24) return `${h}h ago`
  return `${d2}d ago`
}

function copyToClipboard(text: string) {
  navigator.clipboard?.writeText(text).catch(() => {})
}

function downloadJSON(obj: any, filename: string) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function DataViewer() {
  const [items, setItems] = useState<any[]>([])
  const [filter, setFilter] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [expandedProducts, setExpandedProducts] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const { data } = await axios.get('http://localhost:4000/api/data')
      const recent = (data?.items || []).slice(0, 20) // only show recent
      setItems(recent)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let mounted = true
    load()
    let t: any
    if (autoRefresh) {
      t = setInterval(() => { if (mounted) load() }, 5000)
    }
    return () => { mounted = false; if (t) clearInterval(t) }
  }, [autoRefresh])

  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase()
    const list = items.filter(it => {
      const w = (it.website || '').toLowerCase()
      const u = (it.url || '').toLowerCase()
      return !f || w.includes(f) || u.includes(f)
    })
    return list
  }, [items, filter])

  function previewData(d: any) {
    // Summarize to a small preview
    if (d?.meta?.title) {
      const parts = [d.meta.title]
      if (d?.discovered?.items?.length) parts.push(`${d.discovered.items.length} items`)
      if (d?.discovered?.images?.length) parts.push(`${d.discovered.images.length} images`)
      if (d?.extracted?.priceCandidates?.length) parts.push(`${d.extracted.priceCandidates.length} prices`)
      if (d?.products?.length) parts.push(`${d.products.length} products`)
      return parts.join(' · ')
    }
    if (Array.isArray(d)) return `Array(${d.length})`
    if (d?.discovered?.items?.length) return `Discovered: ${d.discovered.items.length} items`
    if (d?.entities?.length) return `Entities: ${d.entities.length}`
    const str = JSON.stringify(d)
    return str.length > 120 ? str.slice(0, 120) + '…' : str
  }

  return (
    <Col gap={16}>
      <H2>Recent Data</H2>
      <Card>
        <Col gap={12}>
          <Row gap={12}>
            <Button onClick={load} disabled={loading}>{loading ? 'Refreshing...' : 'Refresh'}</Button>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} /> Auto-refresh
            </label>
            <div style={{ flex: 1 }} />
            <Label>Filter</Label>
            <Input placeholder="Filter by website or URL" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 320 }} />
            <Button onClick={() => downloadJSON(filtered, 'recent-data.json')}>Export JSON</Button>
          </Row>

          <Col gap={12}>
            {filtered.map((it) => {
              const pageType = it?.data?.pageType || (Array.isArray(it?.data) ? 'array' : typeof it?.data)
              const created = it?.createdAt
              return (
                <Card key={it._id} style={{ borderColor: '#e5e7eb' }}>
                  <Col gap={8}>
                    <Row gap={12}>
                      <span style={{ background: '#eef2ff', color: '#3730a3', padding: '2px 8px', borderRadius: 999 }}>{it.website}</span>
                      <span style={{ background: '#ecfeff', color: '#155e75', padding: '2px 8px', borderRadius: 999 }}>{pageType}</span>
                      <span style={{ color: '#475569' }}>{timeAgo(created)}</span>
                    </Row>
                    <Row gap={8}>
                      <a href={it.url} target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'none', maxWidth: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.url}</a>
                      <Button onClick={() => copyToClipboard(it.url)}>Copy URL</Button>
                    </Row>
                    <div style={{ color: '#334155' }}>{previewData(it.data)}</div>
                    <Row gap={8}>
                      {it.data?.products?.length > 0 && (
                        <Button onClick={() => setExpandedProducts(expandedProducts === it._id ? null : it._id)}>
                          {expandedProducts === it._id ? 'Hide Products' : `View Products (${it.data.products.length})`}
                        </Button>
                      )}
                      <Button onClick={() => setExpanded(expanded === it._id ? null : it._id)}>{expanded === it._id ? 'Hide JSON' : 'View JSON'}</Button>
                      <Button onClick={() => downloadJSON(it.data, `${(it.website || 'data')}-${it._id}.json`)}>Download JSON</Button>
                      <Button onClick={() => copyToClipboard(JSON.stringify(it.data))}>Copy JSON</Button>
                    </Row>
                    {expanded === it._id && (
                      <pre style={{ maxHeight: 320, overflow: 'auto', background: '#0f172a', color: '#e2e8f0', padding: 12, borderRadius: 6 }}>{JSON.stringify(it.data, null, 2)}</pre>
                    )}
                    {expandedProducts === it._id && it.data?.products && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12, marginTop: 8 }}>
                        {it.data.products.map((p: any, idx: number) => (
                          <div key={idx} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, background: '#fff' }}>
                            {p.image_url && (
                              <img
                                src={p.image_url}
                                alt={p.product_title}
                                style={{ width: '100%', height: 160, objectFit: 'contain', borderRadius: 6, marginBottom: 8, background: '#f8fafc' }}
                                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                              />
                            )}
                            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as any }}>
                              {p.product_title || 'Untitled'}
                            </div>
                            {p.price && (
                              <div style={{ color: '#059669', fontWeight: 700, fontSize: 15, marginBottom: 4 }}>{p.price}</div>
                            )}
                            {p.metadata?.snippet && (
                              <div style={{ color: '#64748b', fontSize: 12, marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as any }}>
                                {p.metadata.snippet}
                              </div>
                            )}
                            {p.product_url && (
                              <a href={p.product_url} target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontSize: 12, textDecoration: 'none' }}>
                                View →
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Col>
                </Card>
              )
            })}
            {filtered.length === 0 && (
              <div style={{ color: '#64748b' }}>No recent data to display</div>
            )}
          </Col>
        </Col>
      </Card>
    </Col>
  )
}
