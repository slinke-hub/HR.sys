export type DocumentCategory = 'policy' | 'handbook' | 'safety';
export type DocumentFilter = 'all' | 'read' | 'unread';
export type DocumentAvailability = 'available' | 'unavailable';

export type PreviewDocument = {
  id: string;
  titleKey: 'documentsSamplePolicyTitle' | 'documentsSampleHandbookTitle' | 'documentsSampleSafetyTitle';
  category: DocumentCategory;
  publishedAt: string;
  isRead: boolean;
  availability: DocumentAvailability;
};

export type DocumentsPreviewState = 'loading' | 'empty' | 'offline' | 'error' | 'forbidden' | 'ready';

export const initialDocumentPreview: PreviewDocument[] = [
  { id: 'sample-policy-01', titleKey: 'documentsSamplePolicyTitle', category: 'policy', publishedAt: '2026-12-01', isRead: false, availability: 'available' },
  { id: 'sample-handbook-01', titleKey: 'documentsSampleHandbookTitle', category: 'handbook', publishedAt: '2026-11-15', isRead: true, availability: 'available' },
  { id: 'sample-safety-01', titleKey: 'documentsSampleSafetyTitle', category: 'safety', publishedAt: '2026-10-20', isRead: false, availability: 'unavailable' },
];

export function filterPreviewDocuments(documents: PreviewDocument[], filter: DocumentFilter): PreviewDocument[] {
  return documents.filter(document => filter === 'all' || (filter === 'read' ? document.isRead : !document.isRead));
}

export function setPreviewDocumentReadState(
  documents: PreviewDocument[],
  id: string,
  isRead: boolean,
): PreviewDocument[] {
  return documents.map(document => document.id === id && document.availability === 'available'
    ? { ...document, isRead }
    : document);
}

export function getPreviewDocument(documents: PreviewDocument[], id: string | undefined): PreviewDocument | undefined {
  return documents.find(document => document.id === id);
}

export function resolveDocumentsPreviewState(input: {
  accessAllowed: boolean;
  loading: boolean;
  error: unknown;
  offline: boolean;
  documents: PreviewDocument[];
}): DocumentsPreviewState {
  if (!input.accessAllowed) return 'forbidden';
  if (input.loading) return 'loading';
  if (input.error) return 'error';
  if (input.documents.length === 0) return 'empty';
  if (input.offline) return 'offline';
  return 'ready';
}
