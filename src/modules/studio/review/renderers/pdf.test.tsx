// @vitest-environment jsdom
// A PDF under review is a file someone else wrote. It is opened without letting pdf.js build
// JavaScript from it and without XFA forms.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, settle, stubBrowser, type Mounted } from '../../../magnus/test-dom';

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }));
vi.mock('pdfjs-dist', () => ({ getDocument, GlobalWorkerOptions: {}, TextLayer: class {} }));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/assets/pdf.worker.min.js' }));

let view: Mounted | undefined;
beforeEach(() => {
  stubBrowser();
  getDocument.mockReturnValue({ promise: new Promise(() => {}), destroy: vi.fn(async () => {}) });
});
afterEach(async () => {
  await view?.unmount();
  view = undefined;
  getDocument.mockReset();
});

describe('opening a PDF', () => {
  it('turns off script generation and XFA forms, and uses the worker of this origin', async () => {
    const { usePdf, PDF_OPEN_OPTIONS } = await import('./pdf');
    const { GlobalWorkerOptions } = await import('pdfjs-dist');
    function Probe({ blob }: { blob: Blob }) {
      usePdf(blob);
      return null;
    }
    view = await mount(<Probe blob={new Blob(['%PDF-1.7 fixture'], { type: 'application/pdf' })} />);
    await settle(20);
    expect(PDF_OPEN_OPTIONS).toEqual({ isEvalSupported: false, enableXfa: false });
    expect(getDocument).toHaveBeenCalledOnce();
    const options = getDocument.mock.calls[0]![0] as Record<string, unknown>;
    expect(options.isEvalSupported).toBe(false);
    expect(options.enableXfa).toBe(false);
    expect(options.data).toBeInstanceOf(Uint8Array);
    // No URL is handed to pdf.js: it parses bytes the console downloaded, and fetches nothing itself.
    expect(Object.keys(options).sort()).toEqual(['data', 'enableXfa', 'isEvalSupported']);
    expect(GlobalWorkerOptions.workerSrc).toBe('/assets/pdf.worker.min.js');
  });
});
