'use client';

import { useEffect } from 'react';
import posthog from 'posthog-js';

interface PostHogIdentifyProps {
  userId: string;
}

/**
 * Identify by user id only (build plan §03). No email or other personal
 * properties go to PostHog: the id is enough to join events to a person.
 */
export function PostHogIdentify({ userId }: PostHogIdentifyProps) {
  useEffect(() => {
    posthog.identify(userId);
  }, [userId]);

  return null;
}
