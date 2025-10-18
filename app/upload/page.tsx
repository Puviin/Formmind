'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { FileUpload } from '@/components/file-upload';
import { useToast } from '@/components/toast';
import { Upload, FileText, Clock, CheckCircle, AlertCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { Document, UploadResponse } from '@/lib/types';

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

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [department, setDepartment] = useState('');
  const [notes, setNotes] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const { addToast } = useToast();
  const router = useRouter();

  const handleFileSelect = (selectedFile: File) => {
    setFile(selectedFile);
    setUploadResult(null);
  };

  const handleUpload = async () => {
    if (!file) {
      addToast({
        title: 'No file selected',
        description: 'Please select a file to upload.',
        type: 'error',
      });
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (department) formData.append('department', department);
      if (notes) formData.append('notes', notes);

      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Upload failed');
      }

      // Add validation to ensure the response has the expected structure
      if (!result.document) {
        throw new Error('Invalid response: missing document data');
      }

      console.log('API Response:', result);
      console.log('Response OK:', response.ok);
      console.log('Document:', result.document);

      setUploadResult(result);
      addToast({
        title: 'Upload successful',
        description: `File "${file.name}" uploaded successfully.`,
        type: 'success',
      });
    } catch (error: any) {
      console.error('Upload error:', error);
      addToast({
        title: 'Upload failed',
        description: error.message || 'An error occurred during upload.',
        type: 'error',
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleExtract = async () => {
    if (!uploadResult?.document?.id) {
      addToast({
        title: 'No document to extract',
        description: 'Please upload a file first.',
        type: 'error',
      });
      return;
    }

    setIsExtracting(true);
    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          documentId: uploadResult.document.id,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Extraction failed');
      }

      addToast({
        title: 'Extraction successful',
        description: `Extracted ${result.total_pairs} Q&A pairs from the document.`,
        type: 'success',
      });

      // Redirect to library to review the extracted pairs
      router.push('/library');
    } catch (error: any) {
      addToast({
        title: 'Extraction failed',
        description: error.message || 'An error occurred during extraction.',
        type: 'error',
      });
    } finally {
      setIsExtracting(false);
    }
  };

  return (
    <motion.div 
      className="w-full max-w-4xl mx-auto py-8 px-4 space-y-8"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div className="text-center space-y-4" variants={itemVariants}>
        <h1 className="text-4xl font-extrabold text-primary-600 drop-shadow-lg">
          Upload Forms
        </h1>
        <p className="text-lg text-muted-foreground">
          Upload filled forms to extract question-answer pairs and build your knowledge base.
        </p>
      </motion.div>

      <motion.div className="grid grid-cols-1 lg:grid-cols-2 gap-8" variants={containerVariants}>
        {/* Upload Section */}
        <motion.div variants={itemVariants}>
          <Card className="h-full glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center text-xl">
                <Upload className="w-6 h-6 mr-2 text-primary-500" />
                Upload Document
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <FileUpload
                onFileSelect={handleFileSelect}
                selectedFile={file}
                acceptedTypes={['.docx', '.xlsx', '.csv']}
                maxSizeMB={10}
              />

              <div className="space-y-4">
                <div>
                  <Label htmlFor="department">Department (Optional)</Label>
                  <Input
                    id="department"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g., HR, Finance, Legal"
                    className="mt-1"
                  />
                </div>

                <div>
                  <Label htmlFor="notes">Notes (Optional)</Label>
                  <Textarea
                    id="notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Any additional context about this document..."
                    className="mt-1"
                    rows={3}
                  />
                </div>
              </div>

              <Button
                onClick={handleUpload}
                disabled={!file || isUploading}
                className="w-full gradient-primary text-white hover:shadow-lg transition-all duration-300"
                size="lg"
              >
                {isUploading ? (
                  <>
                    <Clock className="w-4 h-4 mr-2 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 mr-2" />
                    Upload Document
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
                <FileText className="w-6 h-6 mr-2 text-warning-500" />
                Upload Results
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {uploadResult && uploadResult.document ? (
                <div className="space-y-4">
                  <div className="flex items-center space-x-2 text-green-600">
                    <CheckCircle className="w-5 h-5" />
                    <span className="font-medium">Upload Successful</span>
                  </div>

                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Filename:</span>
                      <span className="font-medium">{uploadResult.document.filename}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">File Size:</span>
                      <span className="font-medium">
                        {(uploadResult.document.file_size / 1024 / 1024).toFixed(2)} MB
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">File Type:</span>
                      <span className="font-medium uppercase">{uploadResult.document.file_type}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Upload Date:</span>
                      <span className="font-medium">
                        {new Date(uploadResult.document.upload_date).toLocaleString()}
                      </span>
                    </div>
                    {uploadResult.parsed && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Detected Pairs:</span>
                          <span className="font-medium text-warning-600">
                            {uploadResult.parsed.detected_pairs}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Processing Time:</span>
                          <span className="font-medium">
                            {uploadResult.parsed.processing_time}ms
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <Button
                    onClick={handleExtract}
                    disabled={isExtracting}
                    className="w-full gradient-warning text-white hover:shadow-lg transition-all duration-300"
                    size="lg"
                  >
                    {isExtracting ? (
                      <>
                        <Clock className="w-4 h-4 mr-2 animate-spin" />
                        Extracting Q&A Pairs...
                      </>
                    ) : (
                      <>
                        <FileText className="w-4 h-4 mr-2" />
                        Extract Q&A Pairs
                      </>
                    )}
                  </Button>
                </div>
              ) : (
                <div className="text-center py-8">
                  <AlertCircle className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">
                    Upload a document to see results and extract Q&A pairs.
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
            <CardTitle className="text-lg">Upload Instructions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
              <div className="space-y-2">
                <h4 className="font-medium text-primary-600">Supported Formats</h4>
                <ul className="space-y-1 text-muted-foreground">
                  <li>• Word documents (.docx)</li>
                  <li>• Excel spreadsheets (.xlsx)</li>
                  <li>• CSV files (.csv)</li>
                </ul>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-warning-600">File Requirements</h4>
                <ul className="space-y-1 text-muted-foreground">
                  <li>• Maximum size: 10MB</li>
                  <li>• Must contain Q&A pairs</li>
                  <li>• Clear question formatting</li>
                </ul>
              </div>
              <div className="space-y-2">
                <h4 className="font-medium text-danger-600">Best Practices</h4>
                <ul className="space-y-1 text-muted-foreground">
                  <li>• Use clear question formats</li>
                  <li>• Include department context</li>
                  <li>• Add helpful notes</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </motion.div>
  );
}
