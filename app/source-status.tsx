import React from 'react';

export type SourceStatus = 'loading' | 'ready' | 'error';

export function sourceMessage(status: SourceStatus, name: string) {
  if (status === 'ready') return null;
  return <p role="status">{name}{status === 'loading' ? '載入中…' : '暫時無法載入'}</p>;
}
