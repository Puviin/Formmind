'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/toast';
import { 
  Settings, 
  Trash2, 
  Download, 
  Upload, 
  AlertTriangle,
  Database,
  FileText,
  Library,
  CheckCircle,
  RefreshCw
} from 'lucide-react';
import type { Stats } from '@/lib/types';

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

export default function AdminPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState<string | null>(null);
  const [importData, setImportData] = useState('');
  const { addToast } = useToast();

  React.useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    try {
      setIsLoading(true);
      const response = await fetch('/api/stats');
      if (!response.ok) {
        throw new Error('Failed to fetch stats');
      }
      const data = await response.json();
      setStats(data);
    } catch (error: any) {
      addToast({
        title: 'Error',
        description: error.message || 'Failed to load statistics.',
        type: 'error',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearData = async (type: 'all' | 'documents' | 'questions' | 'answers') => {
    const confirmMessage = {
      all: 'Are you sure you want to clear ALL data? This will delete all documents, questions, and answers. This action cannot be undone.',
      documents: 'Are you sure you want to clear all documents? This will delete all uploaded files and their associated data.',
      questions: 'Are you sure you want to clear all questions? This will delete all questions and their answers.',
      answers: 'Are you sure you want to clear all answers? This will delete all answers but keep the questions.',
    };

    if (!confirm(confirmMessage[type])) {
      return;
    }

    setIsProcessing(type);
    try {
      const response = await fetch('/api/admin', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ type }),
      });

      if (!response.ok) {
        throw new Error('Failed to clear data');
      }

      addToast({
        title: 'Data cleared',
        description: `${type} data has been successfully cleared.`,
        type: 'success',
      });

      // Refresh stats
      await fetchStats();
    } catch (error: any) {
      addToast({
        title: 'Clear failed',
        description: error.message || 'Failed to clear data.',
        type: 'error',
      });
    } finally {
      setIsProcessing(null);
    }
  };

  const handleExport = async (format: 'json' | 'csv') => {
    try {
      const response = await fetch(`/api/export?format=${format}`);
      if (!response.ok) {
        throw new Error('Failed to export data');
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `formmind-export.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      addToast({
        title: 'Export successful',
        description: `Data exported as ${format.toUpperCase()}.`,
        type: 'success',
      });
    } catch (error: any) {
      addToast({
        title: 'Export failed',
        description: error.message || 'Failed to export data.',
        type: 'error',
      });
    }
  };

  const handleImport = async () => {
    if (!importData.trim()) {
      addToast({
        title: 'No data provided',
        description: 'Please paste the data to import.',
        type: 'error',
      });
      return;
    }

    setIsProcessing('import');
    try {
      const response = await fetch('/api/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ data: importData }),
      });

      if (!response.ok) {
        throw new Error('Failed to import data');
      }

      const result = await response.json();
      setImportData('');

      addToast({
        title: 'Import successful',
        description: `Imported ${result.imported_count} Q&A pairs.`,
        type: 'success',
      });

      // Refresh stats
      await fetchStats();
    } catch (error: any) {
      addToast({
        title: 'Import failed',
        description: error.message || 'Failed to import data.',
        type: 'error',
      });
    } finally {
      setIsProcessing(null);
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
        <h1 className="text-4xl font-extrabold text-warning-600 drop-shadow-lg">
          Admin & Settings
        </h1>
        <p className="text-lg text-muted-foreground">
          Manage your FormMind system, export/import data, and perform maintenance tasks.
        </p>
      </motion.div>

      {/* Statistics Overview */}
      <motion.div variants={itemVariants}>
        <Card className="glass-dark">
          <CardHeader>
            <CardTitle className="flex items-center">
              <Database className="w-5 h-5 mr-2 text-primary-500" />
              System Statistics
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
              </div>
            ) : stats ? (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="text-center p-4 rounded-lg bg-primary-500/10">
                  <FileText className="w-8 h-8 text-primary-500 mx-auto mb-2" />
                  <div className="text-2xl font-bold text-primary-600">{stats.documents.total}</div>
                  <div className="text-sm text-muted-foreground">Documents</div>
                </div>
                <div className="text-center p-4 rounded-lg bg-warning-500/10">
                  <Library className="w-8 h-8 text-warning-500 mx-auto mb-2" />
                  <div className="text-2xl font-bold text-warning-600">{stats.questions.total}</div>
                  <div className="text-sm text-muted-foreground">Questions</div>
                </div>
                <div className="text-center p-4 rounded-lg bg-green-500/10">
                  <CheckCircle className="w-8 h-8 text-green-500 mx-auto mb-2" />
                  <div className="text-2xl font-bold text-green-600">{stats.answers.approved}</div>
                  <div className="text-sm text-muted-foreground">Approved Answers</div>
                </div>
                <div className="text-center p-4 rounded-lg bg-yellow-500/10">
                  <RefreshCw className="w-8 h-8 text-yellow-500 mx-auto mb-2" />
                  <div className="text-2xl font-bold text-yellow-600">{stats.answers.pending}</div>
                  <div className="text-sm text-muted-foreground">Pending Answers</div>
                </div>
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                Failed to load statistics
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Data Management */}
        <motion.div variants={itemVariants}>
          <Card className="glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center text-danger-600">
                <Trash2 className="w-5 h-5 mr-2" />
                Data Management
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <Button
                  onClick={() => handleClearData('answers')}
                  disabled={isProcessing === 'answers'}
                  variant="outline"
                  className="w-full text-red-600 hover:text-red-700 hover:bg-red-50"
                >
                  {isProcessing === 'answers' ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Clearing...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Clear All Answers
                    </>
                  )}
                </Button>
                <Button
                  onClick={() => handleClearData('questions')}
                  disabled={isProcessing === 'questions'}
                  variant="outline"
                  className="w-full text-red-600 hover:text-red-700 hover:bg-red-50"
                >
                  {isProcessing === 'questions' ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Clearing...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Clear All Questions
                    </>
                  )}
                </Button>
                <Button
                  onClick={() => handleClearData('documents')}
                  disabled={isProcessing === 'documents'}
                  variant="outline"
                  className="w-full text-red-600 hover:text-red-700 hover:bg-red-50"
                >
                  {isProcessing === 'documents' ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Clearing...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      Clear All Documents
                    </>
                  )}
                </Button>
                <Button
                  onClick={() => handleClearData('all')}
                  disabled={isProcessing === 'all'}
                  variant="destructive"
                  className="w-full"
                >
                  {isProcessing === 'all' ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Clearing All...
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 mr-2" />
                      Clear ALL Data
                    </>
                  )}
                </Button>
              </div>
              <div className="text-xs text-muted-foreground">
                ⚠️ These actions cannot be undone. Make sure to export your data first.
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Export/Import */}
        <motion.div variants={itemVariants}>
          <Card className="glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center text-primary-600">
                <Download className="w-5 h-5 mr-2" />
                Export & Import
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-3">
                <h4 className="font-medium">Export Knowledge Base</h4>
                <div className="flex space-x-2">
                  <Button
                    onClick={() => handleExport('json')}
                    variant="outline"
                    className="flex-1"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Export JSON
                  </Button>
                  <Button
                    onClick={() => handleExport('csv')}
                    variant="outline"
                    className="flex-1"
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Export CSV
                  </Button>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="font-medium">Import Knowledge Base</h4>
                <div>
                  <Label htmlFor="import-data">Paste exported data here:</Label>
                  <Textarea
                    id="import-data"
                    value={importData}
                    onChange={(e) => setImportData(e.target.value)}
                    placeholder="Paste your exported JSON or CSV data here..."
                    className="mt-1"
                    rows={6}
                  />
                </div>
                <Button
                  onClick={handleImport}
                  disabled={isProcessing === 'import' || !importData.trim()}
                  className="w-full gradient-primary text-white"
                >
                  {isProcessing === 'import' ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Importing...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 mr-2" />
                      Import Data
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* System Information */}
      <motion.div variants={itemVariants}>
        <Card className="glass-dark">
          <CardHeader>
            <CardTitle className="flex items-center">
              <Settings className="w-5 h-5 mr-2 text-warning-500" />
              System Information
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div className="space-y-2">
                <h4 className="font-medium text-primary-600">FormMind Version</h4>
                <p className="text-muted-foreground">v1.0.0 MVP</p>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-warning-600">Database</h4>
                <p className="text-muted-foreground">Supabase PostgreSQL</p>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-danger-600">AI Engine</h4>
                <p className="text-muted-foreground">OpenAI GPT-4o-mini</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
