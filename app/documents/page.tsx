'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/toast';
import { 
  FileText, 
  Download, 
  Trash2, 
  RefreshCw, 
  Calendar,
  HardDrive,
  FileType,
  AlertCircle,
  CheckCircle,
  Clock
} from 'lucide-react';
import type { Document } from '@/lib/types';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.1,
    },
  },
};

const itemVariants = {
  hidden: { y: 20, opacity: 0 },
  visible: {
    y: 0,
    opacity: 1,
    transition: {
      type: "spring",
      stiffness: 100,
      damping: 10,
    },
  },
};

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingDoc, setProcessingDoc] = useState<string | null>(null);
  const { addToast } = useToast();

  useEffect(() => {
    fetchDocuments();
  }, []);

  const fetchDocuments = async () => {
    try {
      setIsLoading(true);
      const response = await fetch('/api/documents');
      if (!response.ok) {
        throw new Error('Failed to fetch documents');
      }
      const documents = await response.json();
      setDocuments(documents);
    } catch (error: any) {
      addToast({
        title: 'Error',
        description: error.message || 'Failed to load documents.',
        type: 'error',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownload = async (document: Document) => {
    try {
      const response = await fetch(`/api/documents/${document.id}`);
      if (!response.ok) {
        throw new Error('Failed to download document');
      }
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = document.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (error: any) {
      addToast({
        title: 'Download failed',
        description: error.message || 'Failed to download document.',
        type: 'error',
      });
    }
  };

  const handleDelete = async (documentId: string) => {
    if (!confirm('Are you sure you want to delete this document? This action cannot be undone.')) {
      return;
    }

    try {
      const response = await fetch(`/api/documents/${documentId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to delete document');
      }

      setDocuments(prev => prev.filter(doc => doc.id !== documentId));
      addToast({
        title: 'Document deleted',
        description: 'Document has been successfully deleted.',
        type: 'success',
      });
    } catch (error: any) {
      addToast({
        title: 'Delete failed',
        description: error.message || 'Failed to delete document.',
        type: 'error',
      });
    }
  };

  const handleReExtract = async (documentId: string) => {
    setProcessingDoc(documentId);
    try {
      const response = await fetch(`/api/documents/${documentId}/re-extract`, {
        method: 'POST',
      });

      if (!response.ok) {
        throw new Error('Failed to re-extract document');
      }

      const result = await response.json();
      addToast({
        title: 'Re-extraction completed',
        description: `Extracted ${result.total_pairs} Q&A pairs from the document.`,
        type: 'success',
      });
    } catch (error: any) {
      addToast({
        title: 'Re-extraction failed',
        description: error.message || 'Failed to re-extract document.',
        type: 'error',
      });
    } finally {
      setProcessingDoc(null);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const getFileTypeIcon = (fileType: string) => {
    switch (fileType.toLowerCase()) {
      case 'docx':
        return <FileText className="w-5 h-5 text-blue-500" />;
      case 'xlsx':
        return <FileText className="w-5 h-5 text-green-500" />;
      case 'csv':
        return <FileText className="w-5 h-5 text-yellow-500" />;
      default:
        return <FileType className="w-5 h-5 text-muted-foreground" />;
    }
  };

  const getFileTypeBadgeVariant = (fileType: string) => {
    switch (fileType.toLowerCase()) {
      case 'docx':
        return 'default';
      case 'xlsx':
        return 'secondary';
      case 'csv':
        return 'outline';
      default:
        return 'outline';
    }
  };

  return (
    <motion.div 
      className="w-full max-w-6xl mx-auto py-8 px-4 space-y-8"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div className="text-center space-y-4" variants={itemVariants}>
        <h1 className="text-4xl font-extrabold text-primary-600 drop-shadow-lg">
          Document Management
        </h1>
        <p className="text-lg text-muted-foreground">
          View, download, and manage your uploaded source documents.
        </p>
      </motion.div>

      {/* Statistics */}
      <motion.div variants={itemVariants}>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card className="glass-dark">
            <CardContent className="p-6">
              <div className="flex items-center space-x-2">
                <FileText className="w-5 h-5 text-primary-500" />
                <div>
                  <p className="text-2xl font-bold text-primary-600">{documents.length}</p>
                  <p className="text-sm text-muted-foreground">Total Documents</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="glass-dark">
            <CardContent className="p-6">
              <div className="flex items-center space-x-2">
                <HardDrive className="w-5 h-5 text-warning-500" />
                <div>
                  <p className="text-2xl font-bold text-warning-600">
                    {formatFileSize(documents.reduce((sum, doc) => sum + doc.file_size, 0))}
                  </p>
                  <p className="text-sm text-muted-foreground">Total Storage</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="glass-dark">
            <CardContent className="p-6">
              <div className="flex items-center space-x-2">
                <CheckCircle className="w-5 h-5 text-green-500" />
                <div>
                  <p className="text-2xl font-bold text-green-600">
                    {documents.filter(doc => doc.metadata?.extracted).length}
                  </p>
                  <p className="text-sm text-muted-foreground">Extracted</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="glass-dark">
            <CardContent className="p-6">
              <div className="flex items-center space-x-2">
                <Clock className="w-5 h-5 text-yellow-500" />
                <div>
                  <p className="text-2xl font-bold text-yellow-600">
                    {documents.filter(doc => !doc.metadata?.extracted).length}
                  </p>
                  <p className="text-sm text-muted-foreground">Pending</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </motion.div>

      {/* Documents List */}
      <motion.div variants={itemVariants}>
        <Card className="glass-dark">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center">
                <FileText className="w-5 h-5 mr-2 text-primary-500" />
                Documents ({documents.length})
              </CardTitle>
              <Button
                onClick={fetchDocuments}
                variant="outline"
                size="sm"
                disabled={isLoading}
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
              </div>
            ) : documents.length === 0 ? (
              <div className="text-center py-12">
                <AlertCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                <p className="text-muted-foreground">No documents uploaded yet.</p>
                <p className="text-sm text-muted-foreground mt-2">
                  Go to the Upload page to add your first document.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {documents.map((document) => (
                  <motion.div
                    key={document.id}
                    className="p-4 rounded-lg border border-border/50 bg-muted/30 hover:bg-muted/50 transition-colors"
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-4">
                        {getFileTypeIcon(document.file_type)}
                        <div>
                          <h3 className="font-medium text-foreground">{document.filename}</h3>
                          <div className="flex items-center space-x-4 text-sm text-muted-foreground">
                            <span className="flex items-center">
                              <Calendar className="w-3 h-3 mr-1" />
                              {new Date(document.upload_date).toLocaleDateString()}
                            </span>
                            <span>{formatFileSize(document.file_size)}</span>
                            <Badge variant={getFileTypeBadgeVariant(document.file_type)}>
                              {document.file_type.toUpperCase()}
                            </Badge>
                            {document.metadata?.extracted ? (
                              <Badge variant="default" className="text-green-600">
                                <CheckCircle className="w-3 h-3 mr-1" />
                                Extracted
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="text-yellow-600">
                                <Clock className="w-3 h-3 mr-1" />
                                Pending
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDownload(document)}
                        >
                          <Download className="w-4 h-4 mr-1" />
                          Download
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleReExtract(document.id)}
                          disabled={processingDoc === document.id}
                        >
                          <RefreshCw className={`w-4 h-4 mr-1 ${processingDoc === document.id ? 'animate-spin' : ''}`} />
                          Re-extract
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDelete(document.id)}
                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4 mr-1" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
