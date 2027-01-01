// The browser's own PDF viewer stands in for the host SDK's.
type Labels = {
  loading?: string;
  loadError?: string;
  pageError?: string;
  previousPage?: string;
  nextPage?: string;
  navigationAriaLabel?: string;
  pageIndicator?: (page: number, total: number) => string;
  pageAriaLabel?: (page: number, total: number) => string;
};

export function PdfViewer(props: { src: string; ariaLabel: string; className?: string; labels?: Labels }) {
  return <iframe src={props.src} title={props.ariaLabel} className={props.className} style={{ height: "70vh" }} />;
}
