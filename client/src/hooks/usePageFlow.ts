/**
 * usePageFlow - Hook for flowing book content across page spreads
 * 
 * Takes the book content and paginates it to fit the visual page layout.
 * Content flows continuously: 
 * - Combines all source pages into a single stream
 * - Splits stream into visual pages based on character capacity
 * - Ensures no scrolling by being conservative with capacity
 * - Handles inline images (max 1 per visual page)
 */

import { useMemo } from 'react';
import { BookPage, InlineImage } from './useBookStream';

// Approximate characters per page based on font size and page dimensions
// Increased from 1100 to 1900 to fill page height better while safe from overflow
const CHARS_PER_PAGE_BASE = 1900;
const IMAGE_COST_PERCENTAGE = 0.55; // Image takes ~55% of page height

export interface RenderedPage {
    pageNumber: number;  // Visual page number (1, 2, 3, ...)
    content: string;     // Text content for this visual page
    inlineImage?: {
        imageUrl: string;
        imagePrompt: string;
        isLoading: boolean;
    };
    pdfPageRef?: number; // Reference to original PDF page (of the start of content)
}

export interface PageSpread {
    spreadIndex: number;  // 0, 1, 2, ...
    leftPage: RenderedPage | null;
    rightPage: RenderedPage | null;
}

export interface UsePageFlowReturn {
    spreads: PageSpread[];
    totalSpreads: number;
    totalRenderedPages: number;
    getSpread: (spreadIndex: number) => PageSpread;
}

type ContentSegment =
    | { type: 'text'; content: string; pdfPageRef: number }
    | { type: 'image'; data: InlineImage; pdfPageRef: number };

/**
 * Split text content into pages that fit the visual layout
 * continuously flowing text across page boundaries.
 */
function flowContentIntoPages(
    pages: BookPage[],
    charsPerPage: number
): RenderedPage[] {
    // 1. Flatten all pages into a stream of segments
    const segments: ContentSegment[] = [];

    for (const page of pages) {
        // Image comes first in the visual hierarchy of the source page
        if (page.hasInlineImage && page.inlineImage) {
            segments.push({
                type: 'image',
                data: page.inlineImage,
                pdfPageRef: page.pageNumber
            });
        }

        if (page.textContent) {
            segments.push({
                type: 'text',
                // Add some breathing room between source pages if merging
                content: page.textContent,
                pdfPageRef: page.pageNumber
            });
        }
    }

    const renderedPages: RenderedPage[] = [];
    let currentPageNumber = 1;

    // Current page state
    let currentContent = '';
    let currentImage: InlineImage | undefined = undefined;
    let currentPdfRef: number | undefined = undefined;
    let remainingChars = charsPerPage;

    // Helper to finalize the current page and prepare a new one
    const finalizePage = () => {
        // Only push if there's content or an image
        if (currentContent.trim().length > 0 || currentImage) {
            renderedPages.push({
                pageNumber: currentPageNumber++,
                content: currentContent.trim(), // Trim to avoid leading newlines on new page
                inlineImage: currentImage,
                pdfPageRef: currentPdfRef
            });
        }

        // Reset state
        currentContent = '';
        currentImage = undefined;
        // Keep the ref if we are continuing a text block, but usually we want the ref 
        // of the *next* segment to prompt the new page ref. 
        // We'll update pdfRef when we process the next segment.
        remainingChars = charsPerPage;
    };

    // 2. Consume segments
    for (let i = 0; i < segments.length; i++) {
        const segment = segments[i];

        if (currentPdfRef === undefined) {
            currentPdfRef = segment.pdfPageRef;
        }

        if (segment.type === 'image') {
            const imageCost = Math.floor(charsPerPage * IMAGE_COST_PERCENTAGE);

            // If page already has an image, OR not enough space for image
            // Note: We allow image if it's the VERY first thing on page even if cost > remaining (edge case)
            if (currentImage !== undefined || (remainingChars < imageCost && currentContent.length > 0)) {
                finalizePage();
                currentPdfRef = segment.pdfPageRef;
            }

            // Place image
            currentImage = segment.data;
            remainingChars -= imageCost;

            // If image takes up too much space (more than usually allowed), 
            // we might want to just finalize here if there's barely any room for text
            if (remainingChars < charsPerPage * 0.1) {
                finalizePage();
            }
        }
        else if (segment.type === 'text') {
            let textToProcess = segment.content;

            // If we just finished a page and starting new text segment, ensure we track its source ref
            if (currentContent.length === 0 && currentImage === undefined) {
                currentPdfRef = segment.pdfPageRef;
            } else if (currentContent.length > 0) {
                // If merging with previous text, add a paragraph break
                textToProcess = '\n\n' + textToProcess;
            }

            while (textToProcess.length > 0) {
                // If page is full (or negative space from big image), next page
                if (remainingChars <= 20) { // Small buffer
                    finalizePage();
                    currentPdfRef = segment.pdfPageRef;
                    // Remove leading newlines for the new page
                    textToProcess = textToProcess.trimStart();
                }

                // Determine how much fits
                if (textToProcess.length <= remainingChars) {
                    // Fits completely
                    currentContent += textToProcess;
                    remainingChars -= textToProcess.length;
                    textToProcess = ''; // Done with this segment
                } else {
                    // Needs splitting
                    // Find a good split point
                    let splitIndex = remainingChars;

                    // Look for breakpoint (paragraph > sentence > word)
                    const lookBackLimit = Math.max(0, splitIndex - 200); // Look back up to 200 chars
                    const slice = textToProcess.slice(lookBackLimit, splitIndex);

                    // 1. Paragraph (double newline)
                    const lastPara = slice.lastIndexOf('\n\n');
                    if (lastPara !== -1) {
                        splitIndex = lookBackLimit + lastPara + 2; // Include the newlines
                    } else {
                        // 2. Sentence end
                        const lastSentence = Math.max(
                            slice.lastIndexOf('. '),
                            slice.lastIndexOf('! '),
                            slice.lastIndexOf('? '),
                            slice.lastIndexOf('." '),
                            slice.lastIndexOf('!" '),
                            slice.lastIndexOf('?" ')
                        );
                        if (lastSentence !== -1) {
                            splitIndex = lookBackLimit + lastSentence + 2; // Include space
                        } else {
                            // 3. Word boundary (space)
                            const lastSpace = slice.lastIndexOf(' ');
                            if (lastSpace !== -1) {
                                splitIndex = lookBackLimit + lastSpace + 1;
                            }
                            // Else force split at limit
                        }
                    }

                    // Append the chunk
                    const chunk = textToProcess.slice(0, splitIndex);
                    currentContent += chunk;

                    // Process remainder in next iteration (which will trigger finalizePage)
                    textToProcess = textToProcess.slice(splitIndex);
                    remainingChars = 0; // Force new page
                }
            }
        }
    }

    // Finalize any remaining content
    if (currentContent.trim().length > 0 || currentImage) {
        renderedPages.push({
            pageNumber: currentPageNumber++,
            content: currentContent.trim(),
            inlineImage: currentImage,
            pdfPageRef: currentPdfRef
        });
    }

    return renderedPages;
}

/**
 * Group rendered pages into spreads (pairs of left and right pages)
 */
function groupIntoSpreads(renderedPages: RenderedPage[]): PageSpread[] {
    const spreads: PageSpread[] = [];

    for (let i = 0; i < renderedPages.length; i += 2) {
        const leftPage = renderedPages[i] || null;
        const rightPage = renderedPages[i + 1] || null;

        spreads.push({
            spreadIndex: Math.floor(i / 2),
            leftPage,
            rightPage
        });
    }

    // Ensure at least one spread exists
    if (spreads.length === 0) {
        spreads.push({
            spreadIndex: 0,
            leftPage: null,
            rightPage: null
        });
    }

    return spreads;
}

export function usePageFlow(
    pages: BookPage[],
    fontSize: number = 15
): UsePageFlowReturn {
    // Calculate chars per page based on font size
    // Smaller font = more chars per page
    const charsPerPage = useMemo(() => {
        const baseFontSize = 15;
        // Inverse relationship: larger font = fewer chars
        // Using power of 1.5 to be more aggressive with large fonts
        const ratio = baseFontSize / fontSize;
        return Math.floor(CHARS_PER_PAGE_BASE * Math.pow(ratio, 1.8));
    }, [fontSize]);

    // Split content into rendered pages
    const renderedPages = useMemo(() => {
        if (pages.length === 0) return [];
        return flowContentIntoPages(pages, charsPerPage);
    }, [pages, charsPerPage]);

    // Group into spreads
    const spreads = useMemo(() => {
        return groupIntoSpreads(renderedPages);
    }, [renderedPages]);

    const getSpread = (spreadIndex: number): PageSpread => {
        if (spreadIndex < 0 || spreadIndex >= spreads.length) {
            return {
                spreadIndex,
                leftPage: null,
                rightPage: null
            };
        }
        return spreads[spreadIndex];
    };

    return {
        spreads,
        totalSpreads: spreads.length,
        totalRenderedPages: renderedPages.length,
        getSpread
    };
}
