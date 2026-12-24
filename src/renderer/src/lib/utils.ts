import { cn as cnBase } from 'cn';
import type { Variants } from 'motion/react';

export function cn(...inputs: Parameters<typeof cnBase>): string {
    return cnBase(...inputs);
}

export const enterVariants: Variants = {
    initial: {
        opacity: 0,
        y: 30,
    },
    animate: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.2, ease: 'easeOut' },
    },
    exit: {
        opacity: 0,
        // y: 30,
        transition: { duration: 0.1, ease: 'easeOut' },
    },
};
