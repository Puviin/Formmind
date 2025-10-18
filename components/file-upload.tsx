'use client';

import React, { useCallback, useState } from 'react';
import { motion } from 'framer-motion';
import { Upload, File, X, CheckCircle, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { validateFileType, validateFileSize, formatFileSize } from '@/lib/parsers';

interface FileUploadProps {
  onFileSelect: (file: File) => void;
  onFileRemove?: () => void;
  selectedFile?: File | null;
  isUploading?: boolean;
  maxSizeMB?: number;
  acceptedTypes?: string[];
  className?: string;
  disabled?: boolean;
}

export function FileUpload({
  onFileSelect,
  onFileRemove,
  selectedFile,
  isUploading = false,
  maxSizeMB = 10,
  acceptedTypes = ['.docx', '.xlsx', '.csv'],
  className,
  disabled = false,
}: FileUploadProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading) {
      setIsDragOver(true);
    }
  }, [disabled, isUploading]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    setError(null);

    if (disabled || isUploading) return;

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    const file = files[0];
    handleFileSelect(file);
  }, [disabled, isUploading]);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      setError(null);
      handleFileSelect(files[0]);
    }
  }, []);

  const handleFileSelect = useCallback((file: File) => {
    console.log('FileUpload: File selected:', file.name, file.size);
    
    // Validate file type
    const fileType = validateFileType(file.name);
    console.log('FileUpload: File type validation:', fileType);
    
    if (!fileType) {
      setError(`Unsupported file type. Please upload a ${acceptedTypes.join(', ')} file.`);
      return;
    }

    // Validate file size
    if (!validateFileSize(file.size, maxSizeMB)) {
      setError(`File size exceeds ${maxSizeMB}MB limit. Please upload a smaller file.`);
      return;
    }

    setError(null);
    console.log('FileUpload: Calling onFileSelect with:', file.name);
    onFileSelect(file);
  }, [acceptedTypes, maxSizeMB, onFileSelect]);

  const handleRemoveFile = useCallback(() => {
    setError(null);
    onFileRemove?.();
  }, [onFileRemove]);

  const getFileIcon = (fileName: string) => {
    const extension = fileName.split('.').pop()?.toLowerCase();
    switch (extension) {
      case 'docx':
        return '📄';
      case 'xlsx':
        return '📊';
      case 'csv':
        return '📋';
      default:
        return '📁';
    }
  };

  return (
    <div className={cn('w-full', className)}>
      {/* Upload Area */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2 }}
        className={cn(
          'relative border-2 border-dashed rounded-lg p-8 text-center transition-all duration-200',
          isDragOver
            ? 'border-primary bg-primary/5 scale-105'
            : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-primary/5',
          disabled || isUploading
            ? 'opacity-50 cursor-not-allowed'
            : 'cursor-pointer',
          error && 'border-danger bg-danger/5'
        )}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && !isUploading && document.getElementById('file-input')?.click()}
      >
        <input
          id="file-input"
          type="file"
          accept={acceptedTypes.join(',')}
          onChange={handleFileInput}
          className="hidden"
          disabled={disabled || isUploading}
        />

        <motion.div
          animate={isDragOver ? { scale: 1.1 } : { scale: 1 }}
          transition={{ duration: 0.2 }}
          className="flex flex-col items-center space-y-4"
        >
          {isUploading ? (
            <>
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                className="h-12 w-12 rounded-full border-4 border-primary border-t-transparent"
              />
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Uploading...</p>
                <p className="text-xs text-muted-foreground">Please wait while we process your file</p>
              </div>
            </>
          ) : selectedFile ? (
            <>
              <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
                <CheckCircle className="h-6 w-6 text-green-600" />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">File Selected</p>
                <p className="text-xs text-muted-foreground">Ready to upload</p>
              </div>
            </>
          ) : (
            <>
              <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                <Upload className="h-6 w-6 text-primary" />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">
                  {isDragOver ? 'Drop your file here' : 'Click to upload or drag and drop'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {acceptedTypes.join(', ')} up to {maxSizeMB}MB
                </p>
              </div>
            </>
          )}
        </motion.div>
      </motion.div>

      {/* Selected File Display */}
      {selectedFile && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="mt-4 p-4 bg-muted/50 rounded-lg border"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <span className="text-2xl">{getFileIcon(selectedFile.name)}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatFileSize(selectedFile.size)}
                </p>
              </div>
            </div>
            {!isUploading && (
              <button
                onClick={handleRemoveFile}
                className="p-1 rounded-full hover:bg-muted transition-colors"
                disabled={disabled}
              >
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
              </button>
            )}
          </div>
        </motion.div>
      )}

      {/* Error Display */}
      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 p-3 bg-danger/10 border border-danger/20 rounded-lg"
        >
          <div className="flex items-center space-x-2">
            <AlertCircle className="h-4 w-4 text-danger" />
            <p className="text-sm text-danger">{error}</p>
          </div>
        </motion.div>
      )}

      {/* Upload Progress (if needed) */}
      {isUploading && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-4"
        >
          <div className="w-full bg-muted rounded-full h-2">
            <motion.div
              className="bg-primary h-2 rounded-full"
              initial={{ width: '0%' }}
              animate={{ width: '100%' }}
              transition={{ duration: 2, ease: 'easeInOut' }}
            />
          </div>
        </motion.div>
      )}
    </div>
  );
}

// Multiple File Upload Component
interface MultipleFileUploadProps {
  onFilesSelect: (files: File[]) => void;
  onFileRemove: (index: number) => void;
  selectedFiles: File[];
  isUploading?: boolean;
  maxSizeMB?: number;
  maxFiles?: number;
  acceptedTypes?: string[];
  className?: string;
  disabled?: boolean;
}

export function MultipleFileUpload({
  onFilesSelect,
  onFileRemove,
  selectedFiles,
  isUploading = false,
  maxSizeMB = 10,
  maxFiles = 5,
  acceptedTypes = ['.docx', '.xlsx', '.csv'],
  className,
  disabled = false,
}: MultipleFileUploadProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading) {
      setIsDragOver(true);
    }
  }, [disabled, isUploading]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    setError(null);

    if (disabled || isUploading) return;

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    // Check max files limit
    if (selectedFiles.length + files.length > maxFiles) {
      setError(`Maximum ${maxFiles} files allowed.`);
      return;
    }

    // Validate each file
    const validFiles: File[] = [];
    for (const file of files) {
      const fileType = validateFileType(file.name);
      if (!fileType) {
        setError(`Unsupported file type: ${file.name}. Please upload ${acceptedTypes.join(', ')} files.`);
        return;
      }

      if (!validateFileSize(file.size, maxSizeMB)) {
        setError(`File size exceeds ${maxSizeMB}MB limit: ${file.name}`);
        return;
      }

      validFiles.push(file);
    }

    setError(null);
    onFilesSelect([...selectedFiles, ...validFiles]);
  }, [disabled, isUploading, selectedFiles, maxFiles, maxSizeMB, acceptedTypes, onFilesSelect]);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const fileArray = Array.from(files);
      handleDrop({ dataTransfer: { files: fileArray } } as any);
    }
  }, [handleDrop]);

  return (
    <div className={cn('w-full', className)}>
      {/* Upload Area */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2 }}
        className={cn(
          'relative border-2 border-dashed rounded-lg p-6 text-center transition-all duration-200',
          isDragOver
            ? 'border-primary bg-primary/5 scale-105'
            : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-primary/5',
          disabled || isUploading
            ? 'opacity-50 cursor-not-allowed'
            : 'cursor-pointer',
          error && 'border-danger bg-danger/5'
        )}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && !isUploading && document.getElementById('multiple-file-input')?.click()}
      >
        <input
          id="multiple-file-input"
          type="file"
          accept={acceptedTypes.join(',')}
          multiple
          onChange={handleFileInput}
          className="hidden"
          disabled={disabled || isUploading}
        />

        <div className="flex flex-col items-center space-y-3">
          <Upload className="h-8 w-8 text-primary" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              {isDragOver ? 'Drop files here' : 'Click to upload or drag and drop'}
            </p>
            <p className="text-xs text-muted-foreground">
              {acceptedTypes.join(', ')} up to {maxSizeMB}MB each (max {maxFiles} files)
            </p>
          </div>
        </div>
      </motion.div>

      {/* Selected Files Display */}
      {selectedFiles.length > 0 && (
        <div className="mt-4 space-y-2">
          {selectedFiles.map((file, index) => (
            <motion.div
              key={`${file.name}-${index}`}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="flex items-center justify-between p-3 bg-muted/50 rounded-lg border"
            >
              <div className="flex items-center space-x-3">
                <File className="h-4 w-4 text-muted-foreground" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">
                    {file.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatFileSize(file.size)}
                  </p>
                </div>
              </div>
              {!isUploading && (
                <button
                  onClick={() => onFileRemove(index)}
                  className="p-1 rounded-full hover:bg-muted transition-colors"
                  disabled={disabled}
                >
                  <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                </button>
              )}
            </motion.div>
          ))}
        </div>
      )}

      {/* Error Display */}
      {error && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 p-3 bg-danger/10 border border-danger/20 rounded-lg"
        >
          <div className="flex items-center space-x-2">
            <AlertCircle className="h-4 w-4 text-danger" />
            <p className="text-sm text-danger">{error}</p>
          </div>
        </motion.div>
      )}
    </div>
  );
}
