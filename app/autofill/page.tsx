'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FileUpload } from '@/components/file-upload';
import { useToast } from '@/components/toast';
import { 
  Zap, 
  Upload, 
  Download, 
  CheckCircle, 
  AlertTriangle, 
  XCircle,
  Clock,
  Target
} from 'lucide-react';
import type { AutoFillResponse, QuestionMatch } from '@/lib/types';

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

export default function AutoFillPage() {
  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [result, setResult] = useState<AutoFillResponse | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const { addToast } = useToast();

  const handleFileSelect = (selectedFile: File) => {
    console.log('AutoFill: File selected:', selectedFile.name, selectedFile.size);
    setFile(selectedFile);
    setResult(null);
    setDownloadUrl(null);
  };

  const handleAutoFill = async () => {
    if (!file) {
      addToast({
        title: 'No file selected',
        description: 'Please select a blank form to auto-fill.',
        type: 'error',
      });
      return;
    }

    setIsProcessing(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/autofill', {
        method: 'POST',
        body: formData,
      });

      const data: AutoFillResponse = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Auto-fill failed');
      }

      setResult(data);

      // Create download URL if file was generated
      if (data.download_url) {
        setDownloadUrl(data.download_url);
      }

      addToast({
        title: 'Auto-fill completed',
        description: `Successfully filled ${data.result.matches.length} questions.`,
        type: 'success',
      });
    } catch (error) {
      const err = error as Error;
      addToast({
        title: 'Auto-fill failed',
        description: err.message || 'An error occurred during auto-fill.',
        type: 'error',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownload = () => {
    if (downloadUrl) {
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `filled_${file?.name || 'form'}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.85) return 'text-green-600';
    if (confidence >= 0.70) return 'text-yellow-600';
    return 'text-red-600';
  };

  const getConfidenceBadgeVariant = (confidence: number) => {
    if (confidence >= 0.85) return 'default';
    if (confidence >= 0.70) return 'secondary';
    return 'destructive';
  };

  const getMatchIcon = (match: QuestionMatch) => {
    if (match.confidence >= 0.85) return <CheckCircle className="w-4 h-4 text-green-600" />;
    if (match.confidence >= 0.70) return <AlertTriangle className="w-4 h-4 text-yellow-600" />;
    return <XCircle className="w-4 h-4 text-red-600" />;
  };

  return (
    <motion.div 
      className="w-full max-w-6xl mx-auto py-8 px-4 space-y-8"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div className="text-center space-y-4" variants={itemVariants}>
        <h1 className="text-4xl font-extrabold text-danger-600 drop-shadow-lg">
          Auto-Fill Forms
        </h1>
        <p className="text-lg text-muted-foreground">
          Upload blank forms and let AI automatically fill them using your knowledge base.
        </p>
      </motion.div>

      <motion.div className="grid grid-cols-1 lg:grid-cols-2 gap-8" variants={containerVariants}>
        {/* Upload Section */}
        <motion.div variants={itemVariants}>
          <Card className="h-full glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center text-xl">
                <Upload className="w-6 h-6 mr-2 text-primary-500" />
                Upload Blank Form
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <FileUpload
                onFileSelect={handleFileSelect}
                selectedFile={file}
                acceptedTypes={['.docx', '.xlsx', '.csv']}
                maxSizeMB={10}
                isUploading={isProcessing}
              />

              <div className="p-4 rounded-lg bg-primary-500/10 border border-primary-500/30">
                <p className="text-sm text-muted-foreground">
                  The filled document will be generated in the same format as your uploaded file.
                </p>
              </div>

              <Button
                onClick={handleAutoFill}
                disabled={!file || isProcessing}
                className="w-full gradient-danger text-white hover:shadow-lg transition-all duration-300"
                size="lg"
              >
                {isProcessing ? (
                  <>
                    <Clock className="w-4 h-4 mr-2 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4 mr-2" />
                    Auto-Fill Form
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </motion.div>

        {/* Results Section */}
        <motion.div variants={itemVariants}>
          <Card className="h-full glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center text-xl">
                <Target className="w-6 h-6 mr-2 text-warning-500" />
                Auto-Fill Results
              </CardTitle>
            </CardHeader>
            <CardContent>
              {result ? (
                <div className="space-y-6">
                  {/* Summary Statistics */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="text-center p-4 rounded-lg bg-primary-500/10">
                      <div className="text-2xl font-bold text-primary-600">
                        {result.result.summary.total_questions}
                      </div>
                      <div className="text-sm text-muted-foreground">Total Questions</div>
                    </div>
                    <div className="text-center p-4 rounded-lg bg-green-500/10">
                      <div className="text-2xl font-bold text-green-600">
                        {result.result.summary.matched_count}
                      </div>
                      <div className="text-sm text-muted-foreground">Matched</div>
                    </div>
                    <div className="text-center p-4 rounded-lg bg-yellow-500/10">
                      <div className="text-2xl font-bold text-yellow-600">
                        {result.result.summary.low_confidence_count}
                      </div>
                      <div className="text-sm text-muted-foreground">Low Confidence</div>
                    </div>
                    <div className="text-center p-4 rounded-lg bg-warning-500/10">
                      <div className="text-2xl font-bold text-warning-600">
                        {(result.result.summary.overall_confidence * 100).toFixed(1)}%
                      </div>
                      <div className="text-sm text-muted-foreground">Overall Confidence</div>
                    </div>
                  </div>

                  {/* Download Button */}
                  {downloadUrl && (
                    <Button
                      onClick={handleDownload}
                      className="w-full gradient-primary text-white"
                      size="lg"
                    >
                      <Download className="w-4 h-4 mr-2" />
                      Download Filled Form
                    </Button>
                  )}

                  {/* Matches List */}
                  <div className="space-y-3 max-h-64 overflow-y-auto">
                    <h4 className="font-medium text-foreground">Question Matches</h4>
                    {result.result.matches.map((match, index) => (
                      <motion.div
                        key={index}
                        className={`p-3 rounded-lg border ${
                          match.confidence < 0.75 
                            ? 'bg-yellow-500/10 border-yellow-500/30' 
                            : 'bg-muted/30 border-border/50'
                        }`}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.1 }}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center space-x-2 mb-1">
                              {getMatchIcon(match)}
                              <span className="text-sm font-medium text-foreground">
                                {match.questionText}
                              </span>
                            </div>
                            <p className="text-sm text-muted-foreground mb-2">
                              {match.answerText}
                            </p>
                            <div className="flex items-center space-x-2">
                              <Badge variant={getConfidenceBadgeVariant(match.confidence)}>
                                {(match.confidence * 100).toFixed(1)}% confidence
                              </Badge>
                              {match.confidence < 0.75 && (
                                <Badge variant="secondary" className="text-yellow-600">
                                  Low Confidence
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>

                  {/* Unmatched Questions */}
                  {result.result.unmatched_questions && result.result.unmatched_questions.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="font-medium text-foreground">Unmatched Questions</h4>
                      <div className="space-y-2 max-h-32 overflow-y-auto">
                        {result.result.unmatched_questions.map((question, index) => (
                          <div
                            key={index}
                            className="p-2 rounded bg-red-500/10 border border-red-500/30"
                          >
                            <p className="text-sm text-red-600">{question}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8">
                  <Zap className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">
                    Upload a blank form to see auto-fill results.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </motion.div>

      {/* Instructions */}
      <motion.div variants={itemVariants}>
        <Card className="glass-dark">
          <CardHeader>
            <CardTitle className="text-lg">Auto-Fill Instructions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div className="space-y-2">
                <h4 className="font-medium text-primary-600">How It Works</h4>
                <ul className="space-y-1 text-muted-foreground">
                  <li>• AI analyzes your blank form</li>
                  <li>• Matches questions to knowledge base</li>
                  <li>• Fills in answers automatically</li>
                  <li>• Preserves original formatting</li>
                </ul>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-warning-600">Confidence Levels</h4>
                <ul className="space-y-1 text-muted-foreground">
                  <li>• Green: 85%+ (High confidence)</li>
                  <li>• Yellow: 70-85% (Medium confidence)</li>
                  <li>• Red: Below 70% (Low confidence)</li>
                  <li>• Review low confidence matches</li>
                </ul>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-danger-600">Best Results</h4>
                <ul className="space-y-1 text-muted-foreground">
                  <li>• Use clear question formats</li>
                  <li>• Ensure knowledge base is populated</li>
                  <li>• Review and approve answers first</li>
                  <li>• Check low confidence matches</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
