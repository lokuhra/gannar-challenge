'use client';

import { createContext } from 'react';

/** True while the player has not left the page they arrived on (provided by the player shell). */
export const FirstPageContext = createContext(true);
