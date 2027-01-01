// The login dialog from anywhere: a card says „Konto anmelden“, nobody has to find the Accounts page.
import { create } from "zustand";

export const useLoginOpen = create<{ accountId: string | null }>(() => ({ accountId: null }));
export const openLogin = (accountId: string | null) => useLoginOpen.setState({ accountId });
