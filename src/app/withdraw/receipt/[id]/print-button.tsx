'use client';

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} style={{ border: '1px solid #ccc', background: '#fff', borderRadius: 8, padding: '6px 12px', cursor: 'pointer' }}>
      Save as PDF
    </button>
  );
}
