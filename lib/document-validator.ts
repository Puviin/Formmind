import { validateFilledDocument } from './openai';
import type { QuestionMatch, AutoFillResult } from './types';

// Validate filled document quality
export async function validateDocumentQuality(
  originalText: string,
  filledText: string,
  matches: QuestionMatch[]
): Promise<{
  confidence: number;
  issues: string[];
  recommendations: string[];
  quality_score: number;
}> {
  try {
    // Use AI to validate the filled document
    const aiValidation = await validateFilledDocument(originalText, filledText);
    
    // Additional validation based on matches
    const issues: string[] = [...(aiValidation.issues || [])];
    const recommendations: string[] = [];
    
    // Check for low confidence matches
    const lowConfidenceMatches = matches.filter(m => m.is_low_confidence);
    if (lowConfidenceMatches.length > 0) {
      issues.push(`${lowConfidenceMatches.length} answers have low confidence scores`);
      recommendations.push('Review low-confidence answers for accuracy');
    }
    
    // Check for missing answers
    const emptyAnswers = matches.filter(m => !m.answer || m.answer.trim() === '');
    if (emptyAnswers.length > 0) {
      issues.push(`${emptyAnswers.length} questions have empty answers`);
      recommendations.push('Fill in missing answers manually');
    }
    
    // Check for very short answers
    const shortAnswers = matches.filter(m => m.answer && m.answer.length < 3);
    if (shortAnswers.length > 0) {
      issues.push(`${shortAnswers.length} answers are very short`);
      recommendations.push('Review short answers for completeness');
    }
    
    // Calculate overall quality score
    let qualityScore = aiValidation.confidence || 0.8;
    
    // Deduct points for issues
    qualityScore -= issues.length * 0.1;
    qualityScore -= lowConfidenceMatches.length / matches.length * 0.2;
    qualityScore -= emptyAnswers.length / matches.length * 0.3;
    
    qualityScore = Math.max(0, Math.min(1, qualityScore));
    
    return {
      confidence: aiValidation.confidence || 0.8,
      issues,
      recommendations,
      quality_score: qualityScore,
    };
  } catch (error) {
    console.error('Error validating document quality:', error);
    
    // Fallback validation without AI
    return validateDocumentQualityFallback(matches);
  }
}

// Fallback validation without AI
function validateDocumentQualityFallback(matches: QuestionMatch[]): {
  confidence: number;
  issues: string[];
  recommendations: string[];
  quality_score: number;
} {
  const issues: string[] = [];
  const recommendations: string[] = [];
  
  if (matches.length === 0) {
    return {
      confidence: 0,
      issues: ['No matches found'],
      recommendations: ['Check if questions in the form match your knowledge base'],
      quality_score: 0,
    };
  }
  
  // Check for low confidence matches
  const lowConfidenceMatches = matches.filter(m => m.is_low_confidence);
  if (lowConfidenceMatches.length > 0) {
    issues.push(`${lowConfidenceMatches.length} answers have low confidence scores`);
    recommendations.push('Review low-confidence answers for accuracy');
  }
  
  // Check for missing answers
  const emptyAnswers = matches.filter(m => !m.answer || m.answer.trim() === '');
  if (emptyAnswers.length > 0) {
    issues.push(`${emptyAnswers.length} questions have empty answers`);
    recommendations.push('Fill in missing answers manually');
  }
  
  // Calculate confidence based on match quality
  const averageConfidence = matches.length > 0 
    ? matches.reduce((sum, m) => sum + m.confidence, 0) / matches.length 
    : 0;
  
  // Calculate quality score
  let qualityScore = averageConfidence;
  qualityScore -= issues.length * 0.1;
  qualityScore -= lowConfidenceMatches.length / matches.length * 0.2;
  qualityScore -= emptyAnswers.length / matches.length * 0.3;
  
  qualityScore = Math.max(0, Math.min(1, qualityScore));
  
  return {
    confidence: averageConfidence,
    issues,
    recommendations,
    quality_score: qualityScore,
  };
}

// Validate auto-fill result
export function validateAutoFillResult(result: AutoFillResult): {
  valid: boolean;
  issues: string[];
  warnings: string[];
} {
  const issues: string[] = [];
  const warnings: string[] = [];
  
  // Check for no matches
  if (result.matches.length === 0) {
    issues.push('No questions were matched to answers');
    return { valid: false, issues, warnings };
  }
  
  // Check for low confidence matches
  const lowConfidenceCount = result.matches.filter(m => m.is_low_confidence).length;
  if (lowConfidenceCount > 0) {
    warnings.push(`${lowConfidenceCount} answers have low confidence scores`);
  }
  
  // Check for unmatched questions
  if (result.unmatched_questions.length > 0) {
    warnings.push(`${result.unmatched_questions.length} questions could not be matched`);
  }
  
  // Check overall confidence
  if (result.summary.overall_confidence < 0.5) {
    issues.push('Overall confidence is very low');
  } else if (result.summary.overall_confidence < 0.7) {
    warnings.push('Overall confidence is moderate');
  }
  
  return {
    valid: issues.length === 0,
    issues,
    warnings,
  };
}

// Get quality badge variant
export function getQualityBadgeVariant(qualityScore: number): 'default' | 'secondary' | 'destructive' {
  if (qualityScore >= 0.8) {
    return 'default'; // Green
  } else if (qualityScore >= 0.6) {
    return 'secondary'; // Yellow
  } else {
    return 'destructive'; // Red
  }
}

// Get quality color
export function getQualityColor(qualityScore: number): string {
  if (qualityScore >= 0.8) {
    return 'text-green-600';
  } else if (qualityScore >= 0.6) {
    return 'text-warning-600';
  } else {
    return 'text-danger-600';
  }
}

// Format quality score
export function formatQualityScore(qualityScore: number): string {
  return `${Math.round(qualityScore * 100)}%`;
}

// Generate quality report
export function generateQualityReport(
  matches: QuestionMatch[],
  unmatchedQuestions: string[],
  processingTime: number
): {
  summary: {
    total_questions: number;
    matched_count: number;
    unmatched_count: number;
    low_confidence_count: number;
    overall_confidence: number;
    processing_time: number;
  };
  quality_metrics: {
    match_rate: number;
    confidence_distribution: {
      high: number;
      medium: number;
      low: number;
    };
    average_confidence: number;
  };
  grade: 'excellent' | 'good' | 'fair' | 'poor';
  fill_rate: number;
  recommendation: string;
  recommendations: string[];
} {
  const totalQuestions = matches.length + unmatchedQuestions.length;
  const matchedCount = matches.length;
  const unmatchedCount = unmatchedQuestions.length;
  const lowConfidenceCount = matches.filter(m => m.is_low_confidence).length;
  
  const overallConfidence = matches.length > 0 
    ? matches.reduce((sum, m) => sum + m.confidence, 0) / matches.length 
    : 0;
  
  const matchRate = totalQuestions > 0 ? matchedCount / totalQuestions : 0;
  const fillRate = matchRate; // Same as match rate for this context
  
  // Calculate quality grade
  let grade: 'excellent' | 'good' | 'fair' | 'poor';
  if (fillRate >= 0.9 && overallConfidence >= 0.85) grade = 'excellent';
  else if (fillRate >= 0.7 && overallConfidence >= 0.75) grade = 'good';
  else if (fillRate >= 0.5 && overallConfidence >= 0.65) grade = 'fair';
  else grade = 'poor';
  
  const confidenceDistribution = {
    high: matches.filter(m => m.confidence >= 0.85).length,
    medium: matches.filter(m => m.confidence >= 0.70 && m.confidence < 0.85).length,
    low: matches.filter(m => m.confidence < 0.70).length,
  };
  
  const recommendations: string[] = [];
  
  if (matchRate < 0.8) {
    recommendations.push('Consider adding more Q&A pairs to your knowledge base');
  }
  
  if (lowConfidenceCount > 0) {
    recommendations.push('Review low-confidence matches for accuracy');
  }
  
  if (unmatchedCount > 0) {
    recommendations.push('Check if unmatched questions exist in your knowledge base');
  }
  
  if (overallConfidence < 0.7) {
    recommendations.push('Overall confidence is low - consider reviewing your knowledge base');
  }
  
  return {
    summary: {
      total_questions: totalQuestions,
      matched_count: matchedCount,
      unmatched_count: unmatchedCount,
      low_confidence_count: lowConfidenceCount,
      overall_confidence: overallConfidence,
      processing_time: processingTime,
    },
    quality_metrics: {
      match_rate: matchRate,
      confidence_distribution: confidenceDistribution,
      average_confidence: overallConfidence,
    },
    grade,
    fill_rate: fillRate,
    recommendation: generateRecommendation(grade, fillRate, overallConfidence),
    recommendations,
  };
}

function generateRecommendation(
  grade: string,
  fillRate: number,
  confidence: number
): string {
  if (grade === 'excellent') {
    return 'Excellent quality! All fields filled with high confidence. Ready for immediate use.';
  } else if (grade === 'good') {
    return 'Good quality. Most fields filled correctly. Review medium-confidence fields before use.';
  } else if (grade === 'fair') {
    return 'Fair quality. Several fields need review. Check low-confidence matches carefully.';
  } else {
    return 'Poor quality. Manual review required. Consider improving knowledge base coverage.';
  }
}
