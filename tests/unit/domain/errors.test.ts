import { test, expect } from 'vitest';
import { AppError, messageFor } from '../../../src/domain/errors';

test('R2 messages verbatim', () => {
  expect(messageFor(new AppError('VALIDATION_FAILED', { fields: ['label'] }))).toBe('Check the highlighted field.');
  expect(messageFor(new AppError('DUPLICATE_LABEL'))).toBe('You already have someone with this label.');
  expect(messageFor(new AppError('DUPLICATE_NAME'))).toBe('You already have a group with this name.');
  expect(messageFor(new AppError('LIMIT_REACHED', { limit: 'people' }))).toBe('Limit reached: 100 people.');
  expect(messageFor(new AppError('LIMIT_REACHED', { limit: 'points' }))).toBe('Limit reached: 50 points.');
  expect(messageFor(new AppError('LIMIT_REACHED', { limit: 'groups' }))).toBe('Limit reached: 20 groups.');
  expect(messageFor(new AppError('INVALID_STATE', { archived: true }))).toBe('Restore this person first.');
  expect(messageFor(new AppError('INVALID_STATE'))).toBe("This action isn't available now.");
  expect(messageFor(new AppError('STALE_DATA'))).toBe('This changed in another tab. Your edit was not saved; check and try again.');
  expect(messageFor(new AppError('STORAGE_FULL'))).toBe('Storage is full. Clear history or delete people, then try again.');
  expect(messageFor(new AppError('NO_POINTS'))).toBe('Add at least one point first.');
  expect(messageFor(new AppError('SESSION_ACTIVE'))).toBe('A session is running. End it first.');
  expect(messageFor(new AppError('IMPORT_INVALID', { reason: 'File is larger than 10 MB' }))).toBe("Can't import: File is larger than 10 MB.");
});

test('AppError carries fields and defaults to []', () => {
  expect(new AppError('VALIDATION_FAILED', { fields: ['label', 'colour'] }).fields).toEqual(['label', 'colour']);
  expect(new AppError('NO_POINTS').fields).toEqual([]);
  expect(new AppError('NO_POINTS')).toBeInstanceOf(Error);
});
