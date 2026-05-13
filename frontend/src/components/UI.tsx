import { CSSProperties, ReactNode } from 'react'

export function Container({ children }: { children: ReactNode }) {
  return <div style={{ maxWidth: 960, margin: '0 auto', padding: 16 }}>{children}</div>
}

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, boxShadow: '0 1px 2px rgba(0,0,0,0.04)', background: '#fff', ...style }}>{children}</div>
}

export function H1({ children }: { children: ReactNode }) {
  return <h1 style={{ fontSize: 24, margin: '8px 0 16px' }}>{children}</h1>
}
export function H2({ children }: { children: ReactNode }) {
  return <h2 style={{ fontSize: 20, margin: '8px 0 12px' }}>{children}</h2>
}

export function Row({ children, gap = 12 }: { children: ReactNode; gap?: number }) {
  return <div style={{ display: 'flex', gap, alignItems: 'center' }}>{children}</div>
}

export function Col({ children, gap = 12 }: { children: ReactNode; gap?: number }) {
  return <div style={{ display: 'grid', gap }}>{children}</div>
}

export function Button({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }) {
  return <button onClick={onClick} disabled={disabled} style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid #2563eb', background: disabled ? '#93c5fd' : '#3b82f6', color: '#fff', cursor: disabled ? 'not-allowed' : 'pointer' }}>{children}</button>
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', width: '100%', ...(props.style || {}) }} />
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', width: '100%', ...(props.style || {}) }} />
}

export function Label({ children }: { children: ReactNode }) {
  return <label style={{ fontWeight: 600 }}>{children}</label>
}
