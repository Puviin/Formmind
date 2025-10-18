-- Migration to add context and user_notes columns to answers table
-- Run this in your Supabase SQL Editor

ALTER TABLE answers ADD COLUMN context TEXT;
ALTER TABLE answers ADD COLUMN user_notes TEXT;

