import React from 'react';
import { render, act } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { SettingsProvider, useSettings } from './SettingsContext';

function SettingsHarness() {
    const { darkMode, fontSize } = useSettings();
    return (
        <div>
            <span data-testid="dark">{String(darkMode)}</span>
            <span data-testid="font">{fontSize}</span>
        </div>
    );
}

describe('SettingsProvider', () => {
    let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        localStorage.clear();
        consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        consoleWarnSpy.mockRestore();
    });

    it('uses defaults when localStorage is empty', () => {
        const { getByTestId } = render(
            <SettingsProvider>
                <SettingsHarness />
            </SettingsProvider>,
        );

        expect(getByTestId('dark').textContent).toBe('false');
        expect(getByTestId('font').textContent).toBe('medium');
    });

    it('loads valid JSON from localStorage', () => {
        localStorage.setItem(
            'booklume-settings',
            JSON.stringify({ darkMode: true, fontSize: 'large' }),
        );

        const { getByTestId } = render(
            <SettingsProvider>
                <SettingsHarness />
            </SettingsProvider>,
        );

        expect(getByTestId('dark').textContent).toBe('true');
        expect(getByTestId('font').textContent).toBe('large');
    });

    it('gracefully falls back to defaults on corrupted localStorage', () => {
        localStorage.setItem('booklume-settings', '{not valid json!!!');

        const { getByTestId } = render(
            <SettingsProvider>
                <SettingsHarness />
            </SettingsProvider>,
        );

        // Should NOT crash — falls back to defaults.
        expect(getByTestId('dark').textContent).toBe('false');
        expect(getByTestId('font').textContent).toBe('medium');
        expect(consoleWarnSpy).toHaveBeenCalledWith(
            expect.stringContaining('Failed to parse saved settings'),
        );
    });
});
