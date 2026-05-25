import raw from '../advisors.csv?raw';

const advisorEmails = new Set(
  raw.split('\n').map((line) => line.trim().toLowerCase()).filter(Boolean)
);

export const isAdvisorEmail = (email: string | null | undefined): boolean =>
  !!email && advisorEmails.has(email.trim().toLowerCase());
