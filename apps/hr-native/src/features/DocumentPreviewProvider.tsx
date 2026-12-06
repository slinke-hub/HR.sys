import { createContext, useContext, useMemo, useState, type PropsWithChildren } from 'react';
import { initialDocumentPreview, setPreviewDocumentReadState, type PreviewDocument } from '@/features/documentsPreview';

type DocumentPreviewContextValue = {
  documents: PreviewDocument[];
  setReadState: (id: string, isRead: boolean) => void;
};

const DocumentPreviewContext = createContext<DocumentPreviewContextValue | null>(null);

export function DocumentPreviewProvider({ children }: PropsWithChildren) {
  const [documents, setDocuments] = useState(initialDocumentPreview);
  const value = useMemo<DocumentPreviewContextValue>(() => ({
    documents,
    setReadState: (id, isRead) => setDocuments(current => setPreviewDocumentReadState(current, id, isRead)),
  }), [documents]);

  return (
    <DocumentPreviewContext.Provider value={value}>
      {children}
    </DocumentPreviewContext.Provider>
  );
}

export function useDocumentPreview() {
  const context = useContext(DocumentPreviewContext);
  if (!context) throw new Error('useDocumentPreview must be used inside DocumentPreviewProvider');
  return context;
}
