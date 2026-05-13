import { useState } from 'react'
import { UrlScrape } from './UrlScrape'
import { UploadDoc } from './UploadDoc'
import { DataViewer } from './DataViewer'
import { Dashboard } from './Dashboard'
import { Container, Card, H1, Row } from '../components/UI'

type Tab = 'dashboard' | 'url' | 'upload' | 'data'

const TABS: { key: Tab; label: string }[] = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'url', label: 'URL Scraping' },
  { key: 'upload', label: 'Document Upload' },
  { key: 'data', label: 'Data Viewer' },
]

export function App() {
  const [tab, setTab] = useState<Tab>('dashboard')

  return (
    <div style={{ fontFamily: 'Inter, system-ui, Avenir, Helvetica, Arial, sans-serif', background: '#f8fafc', minHeight: '100vh' }}>
      <Container>
        <H1>Scraping Plugin Dashboard</H1>
        <Card>
          <Row gap={8}>
            {TABS.map(t => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                style={{
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: tab === t.key ? '1px solid #2563eb' : '1px solid #cbd5e1',
                  background: tab === t.key ? '#3b82f6' : '#fff',
                  color: tab === t.key ? '#fff' : '#334155',
                  cursor: 'pointer',
                  fontWeight: tab === t.key ? 700 : 500,
                  fontSize: 14,
                  transition: 'all 0.15s',
                }}
              >
                {t.label}
              </button>
            ))}
          </Row>
        </Card>

        <div style={{ marginTop: 16 }}>
          <div style={{ display: tab === 'dashboard' ? 'block' : 'none' }}>
            <Card><Dashboard /></Card>
          </div>
          <div style={{ display: tab === 'url' ? 'block' : 'none' }}>
            <Card><UrlScrape /></Card>
          </div>
          <div style={{ display: tab === 'upload' ? 'block' : 'none' }}>
            <Card><UploadDoc /></Card>
          </div>
          <div style={{ display: tab === 'data' ? 'block' : 'none' }}>
            <Card><DataViewer /></Card>
          </div>
        </div>
      </Container>
    </div>
  )
}
