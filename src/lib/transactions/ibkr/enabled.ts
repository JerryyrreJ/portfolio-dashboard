// Server-side opt-in for the experimental, preview-only CSV workflow.
export function isIbkrPreviewEnabled(): boolean {
  return process.env.FOLIO_IBKR_PREVIEW === 'true';
}
