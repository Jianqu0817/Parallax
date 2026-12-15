type MasteryStatus = 'unseen' | 'tentative' | 'mastered'
type InsightCategory = 'cognitive_style' | 'effective_analogy' | 'interest_topic' | 'friction_trigger' | 'goal_context' | 'preference'

export interface KnowledgeConcept {
  concept_id: string
  concept_name: string
  status: MasteryStatus
  solo_level?: number
  confidence?: number
  evidence_ids: string[]
  next_review_at: string | null
  interval_days: number
  review_count: number
}

export interface Insight {
  insight_id: string
  category: InsightCategory
  summary: string
  evidence_quote: string
  pinned: boolean
  user_edited: boolean
  confidence?: number
  source_session_id?: string | null
}

export interface LearnerMemory {
  profile: {
    display_name: string
    background: string
    learning_goals: string[]
    target_depth: 'overview' | 'apply' | 'mastery'
    preferred_control_mode: 'guided' | 'self_directed' | 'hybrid'
    pace_preference: 'gentle' | 'balanced' | 'fast'
    cognitive_style_summary: string
    style_notes: string[]
    interests?: string[]
    personality_notes?: string
    teaching_style_preferences?: string[]
    learning_habits?: string[]
    friction_points?: string[]
    self_reported_knowledge?: { domain: string; level: 'heard_of' | 'basic' | 'working' | 'advanced'; note: string }[]
    practice_preference?: string
    onboarding_completed_at?: string | null
    onboarding_skipped_at?: string | null
  }
  knowledge_states: Record<string, KnowledgeConcept>
  misconceptions: { misconception_id: string; concept_id: string; description: string; resolved: boolean; evidence_quote: string }[]
  evidence_records: { evidence_id: string; evidence_quote: string; evidence_type: string; is_classroom_evidence: boolean }[]
  proposition_graph: {
    propositions: { prop_id: string; statement: string; domain_tag: string; source_session_id?: string | null }[]
    chains: { chain_id: string; premise_prop_ids: string[]; conclusion_prop_id: string; justification: string }[]
  }
  user_insights: Insight[]
}
