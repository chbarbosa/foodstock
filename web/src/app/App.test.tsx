import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('FoodStock shell', () => {
  it('renders identifiable, meaningful main content', () => {
    render(<App />);
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'FoodStock', level: 1 })).toBeVisible();
    expect(screen.getByText('Restaurant inventory management')).toBeVisible();
    expect(screen.getByText('The new web client is in development.')).toBeVisible();
  });
});
