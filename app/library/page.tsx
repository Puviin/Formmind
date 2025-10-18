'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/toast';
import { 
  Library, 
  Search, 
  Filter, 
  Plus, 
  CheckCircle, 
  XCircle, 
  Clock, 
  FileText,
  Edit,
  Trash2,
  ThumbsUp,
  ThumbsDown
} from 'lucide-react';
import type { Question, Answer } from '@/lib/types';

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

export default function LibraryPage() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [selectedQuestion, setSelectedQuestion] = useState<Question | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [isLoading, setIsLoading] = useState(true);
  const [isAddingAnswer, setIsAddingAnswer] = useState(false);
  const [newAnswerText, setNewAnswerText] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeduplicating, setIsDeduplicating] = useState(false);
  const [editingAnswerId, setEditingAnswerId] = useState<string | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [editedAnswerText, setEditedAnswerText] = useState('');
  const [editedQuestionText, setEditedQuestionText] = useState('');
  const [editedUserNotes, setEditedUserNotes] = useState('');
  const { addToast } = useToast();

  useEffect(() => {
    fetchQuestions();
  }, [searchTerm, statusFilter]);

  const fetchQuestions = async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams();
      if (searchTerm) params.append('search', searchTerm);
      if (statusFilter !== 'all') params.append('status', statusFilter);

      const response = await fetch(`/api/library?${params.toString()}`);
      if (!response.ok) {
        throw new Error('Failed to fetch questions');
      }

      const data = await response.json();
      console.log('DEBUG: Frontend received questions:', data.length);
      console.log('DEBUG: Sample question data:', data[0]);
      setQuestions(data);
      
      // Auto-select first question if none selected
      if (data.length > 0 && !selectedQuestion) {
        setSelectedQuestion(data[0]);
      }
    } catch (error: any) {
      addToast({
        title: 'Error',
        description: error.message || 'Failed to load questions.',
        type: 'error',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAnswerStatusChange = async (answerId: string, status: 'approved' | 'rejected' | 'pending') => {
    try {
      const response = await fetch(`/api/library/answers/${answerId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      });

      if (!response.ok) {
        throw new Error('Failed to update answer status');
      }

      // Update local state
      setQuestions(prev => prev.map(q => ({
        ...q,
        answers: q.answers.map(a => 
          a.id === answerId ? { ...a, status } : a
        )
      })));

      if (selectedQuestion) {
        setSelectedQuestion(prev => prev ? {
          ...prev,
          answers: prev.answers.map(a => 
            a.id === answerId ? { ...a, status } : a
          )
        } : null);
      }

      addToast({
        title: 'Status updated',
        description: `Answer ${status} successfully.`,
        type: 'success',
      });
    } catch (error: any) {
      addToast({
        title: 'Error',
        description: error.message || 'Failed to update answer status.',
        type: 'error',
      });
    }
  };

  const handleAddAnswer = async () => {
    if (!selectedQuestion || !newAnswerText.trim()) {
      addToast({
        title: 'Invalid input',
        description: 'Please enter an answer text.',
        type: 'error',
      });
      return;
    }

    try {
      setIsAddingAnswer(true);
      const response = await fetch(`/api/library/questions/${selectedQuestion.id}/answers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ answer_text: newAnswerText.trim() }),
      });

      if (!response.ok) {
        throw new Error('Failed to add answer');
      }

      const newAnswer = await response.json();
      
      // Update local state
      setSelectedQuestion(prev => prev ? {
        ...prev,
        answers: [...prev.answers, newAnswer]
      } : null);

      setQuestions(prev => prev.map(q => 
        q.id === selectedQuestion.id 
          ? { ...q, answers: [...q.answers, newAnswer] }
          : q
      ));

      setNewAnswerText('');
      setIsDialogOpen(false);

      addToast({
        title: 'Answer added',
        description: 'New answer added successfully.',
        type: 'success',
      });
    } catch (error: any) {
      addToast({
        title: 'Error',
        description: error.message || 'Failed to add answer.',
        type: 'error',
      });
    } finally {
      setIsAddingAnswer(false);
    }
  };

  const handleDeduplicate = async () => {
    try {
      setIsDeduplicating(true);
      const response = await fetch('/api/library/deduplicate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error('Failed to deduplicate');
      }

      const result = await response.json();
      
      // Refresh the questions list
      await fetchQuestions();

      addToast({
        title: 'Deduplication complete',
        description: `Removed ${result.data.removed_count} duplicate answers.`,
        type: 'success',
      });
    } catch (error: any) {
      addToast({
        title: 'Error',
        description: error.message || 'Failed to deduplicate answers.',
        type: 'error',
      });
    } finally {
      setIsDeduplicating(false);
    }
  };

  const handleStartEditAnswer = (answer: Answer) => {
    setEditingAnswerId(answer.id);
    setEditedAnswerText(answer.answer_text);
    setEditedUserNotes(answer.user_notes || '');
  };

  const handleSaveAnswer = async (answerId: string) => {
    try {
      const response = await fetch(`/api/library/answers/${answerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          answer_text: editedAnswerText,
          user_notes: editedUserNotes 
        }),
      });
      
      if (!response.ok) throw new Error('Failed to update answer');
      
      // Update local state
      setQuestions(prev => prev.map(q => ({
        ...q,
        answers: q.answers.map(a => 
          a.id === answerId 
            ? { ...a, answer_text: editedAnswerText, user_notes: editedUserNotes }
            : a
        )
      })));
      
      if (selectedQuestion) {
        setSelectedQuestion(prev => prev ? {
          ...prev,
          answers: prev.answers.map(a => 
            a.id === answerId 
              ? { ...a, answer_text: editedAnswerText, user_notes: editedUserNotes }
              : a
          )
        } : null);
      }
      
      setEditingAnswerId(null);
      addToast({ title: 'Success', description: 'Answer updated', type: 'success' });
    } catch (error: any) {
      addToast({ title: 'Error', description: error.message, type: 'error' });
    }
  };

  const handleStartEditQuestion = (question: Question) => {
    setEditingQuestionId(question.id);
    setEditedQuestionText(question.canonical_text);
  };

  const handleSaveQuestion = async (questionId: string) => {
    try {
      const response = await fetch(`/api/library/questions/${questionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ canonical_text: editedQuestionText }),
      });
      
      if (!response.ok) throw new Error('Failed to update question');
      
      // Update local state
      setQuestions(prev => prev.map(q => 
        q.id === questionId ? { ...q, canonical_text: editedQuestionText } : q
      ));
      
      if (selectedQuestion?.id === questionId) {
        setSelectedQuestion({ ...selectedQuestion, canonical_text: editedQuestionText });
      }
      
      setEditingQuestionId(null);
      addToast({ title: 'Success', description: 'Question updated and embedding regenerated', type: 'success' });
    } catch (error: any) {
      addToast({ title: 'Error', description: error.message, type: 'error' });
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'approved': return 'default';
      case 'pending': return 'secondary';
      case 'rejected': return 'destructive';
      default: return 'outline';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'approved': return <CheckCircle className="w-4 h-4" />;
      case 'pending': return <Clock className="w-4 h-4" />;
      case 'rejected': return <XCircle className="w-4 h-4" />;
      default: return <Clock className="w-4 h-4" />;
    }
  };

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.85) return 'text-green-600';
    if (confidence >= 0.70) return 'text-yellow-600';
    return 'text-red-600';
  };

  const filteredQuestions = questions.filter(q => {
    const matchesSearch = q.canonical_text.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'all' || 
      q.answers.some(a => a.status === statusFilter);
    return matchesSearch && matchesStatus;
  });

  return (
    <motion.div 
      className="w-full max-w-7xl mx-auto py-8 px-4 space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      <motion.div className="text-center space-y-4" variants={itemVariants}>
        <h1 className="text-4xl font-extrabold text-warning-600 drop-shadow-lg">
          Answer Library
        </h1>
        <p className="text-lg text-muted-foreground">
          Review, approve, and manage your extracted question-answer pairs.
        </p>
      </motion.div>

      {/* Search and Filter Bar */}
      <motion.div variants={itemVariants}>
        <Card className="glass-dark">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                  <Input
                    placeholder="Search questions..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>
              <div className="flex gap-4">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-48">
                    <Filter className="w-4 h-4 mr-2" />
                    <SelectValue placeholder="Filter by status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="approved">Approved</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="rejected">Rejected</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  onClick={handleDeduplicate}
                  disabled={isDeduplicating}
                  variant="outline"
                  className="text-warning-600 hover:text-warning-700 hover:bg-warning-50"
                >
                  {isDeduplicating ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-warning-600 mr-2"></div>
                      Removing Duplicates...
                    </>
                  ) : (
                    <>
                      <Filter className="w-4 h-4 mr-2" />
                      Remove Duplicates
                    </>
                  )}
                </Button>
                <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                  <DialogTrigger asChild>
                    <Button className="gradient-primary text-white">
                      <Plus className="w-4 h-4 mr-2" />
                      Add Answer
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add New Answer</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div>
                        <Label htmlFor="question">Question</Label>
                        <Input
                          id="question"
                          value={selectedQuestion?.canonical_text || ''}
                          disabled
                          className="mt-1"
                        />
                      </div>
                      <div>
                        <Label htmlFor="answer">Answer Text</Label>
                        <Textarea
                          id="answer"
                          value={newAnswerText}
                          onChange={(e) => setNewAnswerText(e.target.value)}
                          placeholder="Enter the answer text..."
                          className="mt-1"
                          rows={4}
                        />
                      </div>
                      <div className="flex justify-end space-x-2">
                        <Button
                          variant="outline"
                          onClick={() => setIsDialogOpen(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          onClick={handleAddAnswer}
                          disabled={isAddingAnswer || !newAnswerText.trim()}
                          className="gradient-primary text-white"
                        >
                          {isAddingAnswer ? 'Adding...' : 'Add Answer'}
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Split Screen Layout */}
      <motion.div 
        className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-[600px]"
        variants={containerVariants}
      >
        {/* Left Panel - Questions List */}
        <motion.div variants={itemVariants}>
          <Card className="h-full glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center">
                <Library className="w-5 h-5 mr-2 text-primary-500" />
                Questions ({filteredQuestions.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="h-[500px] overflow-y-auto">
                {isLoading ? (
                  <div className="flex items-center justify-center h-full">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500"></div>
                  </div>
                ) : filteredQuestions.length === 0 ? (
                  <div className="flex items-center justify-center h-full text-muted-foreground">
                    <div className="text-center">
                      <Library className="w-12 h-12 mx-auto mb-4 opacity-50" />
                      <p>No questions found</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 p-4">
                    {filteredQuestions.map((question) => (
                      <motion.div
                        key={question.id}
                        className={`p-4 rounded-lg cursor-pointer transition-all duration-200 ${
                          selectedQuestion?.id === question.id
                            ? 'bg-primary-500/20 border border-primary-500/50'
                            : 'bg-muted/50 hover:bg-muted/80'
                        }`}
                        onClick={() => setSelectedQuestion(question)}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                      >
                        <div className="space-y-2">
                          {editingQuestionId === question.id ? (
                            <div className="space-y-2">
                              <Input
                                value={editedQuestionText}
                                onChange={(e) => setEditedQuestionText(e.target.value)}
                                className="w-full"
                              />
                              <div className="flex gap-2">
                                <Button size="sm" onClick={() => handleSaveQuestion(question.id)}>Save</Button>
                                <Button size="sm" variant="outline" onClick={() => setEditingQuestionId(null)}>Cancel</Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between">
                              <p className="text-sm font-medium line-clamp-2 flex-1">
                                {question.canonical_text}
                              </p>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleStartEditQuestion(question)}
                                className="ml-2"
                              >
                                <Edit className="w-3 h-3" />
                              </Button>
                            </div>
                          )}
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <div className="flex items-center space-x-2">
                              <span>{question.answers.length} answers</span>
                              {question.answers.length > 1 && (
                                <Badge variant="outline" className="text-xs text-warning-600 border-warning-600">
                                  Check for duplicates
                                </Badge>
                              )}
                            </div>
                            <span>{new Date(question.created_at).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Right Panel - Answers List */}
        <motion.div variants={itemVariants}>
          <Card className="h-full glass-dark">
            <CardHeader>
              <CardTitle className="flex items-center">
                <FileText className="w-5 h-5 mr-2 text-warning-500" />
                Answers
                {selectedQuestion && (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    ({selectedQuestion.answers.length})
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="h-[500px] overflow-y-auto">
                {!selectedQuestion ? (
                  <div className="flex items-center justify-center h-full text-muted-foreground">
                    <div className="text-center">
                      <FileText className="w-12 h-12 mx-auto mb-4 opacity-50" />
                      <p>Select a question to view answers</p>
                    </div>
                  </div>
                ) : selectedQuestion.answers.length === 0 ? (
                  <div className="flex items-center justify-center h-full text-muted-foreground">
                    <div className="text-center">
                      <FileText className="w-12 h-12 mx-auto mb-4 opacity-50" />
                      <p>No answers for this question</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 p-4">
                    {selectedQuestion.answers.map((answer) => (
                      <motion.div
                        key={answer.id}
                        className="p-4 rounded-lg bg-muted/30 border border-border/50"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3 }}
                      >
                        <div className="space-y-3">
                          {editingAnswerId === answer.id ? (
                            <div className="space-y-3">
                              <Textarea
                                value={editedAnswerText}
                                onChange={(e) => setEditedAnswerText(e.target.value)}
                                className="w-full"
                                rows={3}
                              />
                              <Textarea
                                value={editedUserNotes}
                                onChange={(e) => setEditedUserNotes(e.target.value)}
                                placeholder="Add notes about this answer..."
                                className="w-full"
                                rows={2}
                              />
                              <div className="flex gap-2">
                                <Button size="sm" onClick={() => handleSaveAnswer(answer.id)}>Save</Button>
                                <Button size="sm" variant="outline" onClick={() => setEditingAnswerId(null)}>Cancel</Button>
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="flex items-start justify-between">
                                <div className="flex-1">
                                  <p className="text-sm text-foreground mb-2">
                                    {answer.answer_text}
                                  </p>
                                  {answer.context && (
                                    <div className="text-xs text-muted-foreground bg-muted/20 p-2 rounded mb-2">
                                      <strong>Context:</strong> {answer.context}
                                    </div>
                                  )}
                                  {answer.user_notes && (
                                    <div className="text-xs text-blue-600 bg-blue-50 p-2 rounded mb-2">
                                      <strong>Notes:</strong> {answer.user_notes}
                                    </div>
                                  )}
                                  <div className="flex items-center space-x-4 text-xs text-muted-foreground">
                                    <span>Confidence: <span className={getConfidenceColor(answer.confidence)}>
                                      {(answer.confidence * 100).toFixed(1)}%
                                    </span></span>
                                    <span>Source: {answer.source_document?.filename || 'Manual'}</span>
                                    <span>{new Date(answer.created_at).toLocaleDateString()}</span>
                                  </div>
                                </div>
                                <Badge variant={getStatusBadgeVariant(answer.status)} className="ml-2">
                                  {getStatusIcon(answer.status)}
                                  <span className="ml-1 capitalize">{answer.status}</span>
                                </Badge>
                              </div>
                              <Button 
                                size="sm" 
                                variant="ghost"
                                onClick={() => handleStartEditAnswer(answer)}
                                className="mr-2"
                              >
                                <Edit className="w-3 h-3 mr-1" />
                                Edit
                              </Button>
                            </div>
                          )}
                          
                          {editingAnswerId !== answer.id && (
                            <div className="flex items-center space-x-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleAnswerStatusChange(answer.id, 'approved')}
                                disabled={answer.status === 'approved'}
                                className="text-green-600 hover:text-green-700 hover:bg-green-50"
                              >
                                <ThumbsUp className="w-3 h-3 mr-1" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleAnswerStatusChange(answer.id, 'rejected')}
                                disabled={answer.status === 'rejected'}
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <ThumbsDown className="w-3 h-3 mr-1" />
                                Reject
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleAnswerStatusChange(answer.id, 'pending')}
                                disabled={answer.status === 'pending'}
                                className="text-yellow-600 hover:text-yellow-700 hover:bg-yellow-50"
                              >
                                <Clock className="w-3 h-3 mr-1" />
                                Pending
                              </Button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
