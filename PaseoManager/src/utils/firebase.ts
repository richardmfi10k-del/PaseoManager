import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getFirestore, 
  doc, 
  collection, 
  onSnapshot, 
  setDoc, 
  deleteDoc, 
  getDocFromServer,
  getDocs,
  writeBatch
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { Participant, Payment, TripSettings, Expense } from '../types';
import { INITIAL_SETTINGS, INITIAL_PARTICIPANTS, INITIAL_PAYMENTS, INITIAL_EXPENSES } from './storage';

// Firebase credentials directly embedded for rock-solid reliability across all deployments
export const firebaseConfig = {
  projectId: "sistema-de-pedidos-7f91f",
  appId: "1:611940942676:web:4d9a91ff2c69e811dabec1",
  apiKey: "AIzaSyA8nsDapmnCRbcC1391giFerUMeVQt0g74",
  authDomain: "sistema-de-pedidos-7f91f.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-paseomanager-1e8bf4a1-6d12-4861-b8d6-ca4c53be76dc",
  storageBucket: "sistema-de-pedidos-7f91f.firebasestorage.app",
  messagingSenderId: "611940942676",
  measurementId: "",
  oAuthClientId: "611940942676-l6c42d1r8s6uqe94jb98imen0pbvg0e3.apps.googleusercontent.com",
};

// Initialize Firebase App
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// CRITICAL: Must pass firestoreDatabaseId if defined in config
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationType = typeof OperationType[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

// Validate connection
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client is offline, using offline cache');
    }
    return false;
  }
}

// Realtime subscription for full live synchronization across all devices
export function subscribeToTripLive(
  onData: (data: {
    settings: TripSettings | null;
    participants: Participant[];
    payments: Payment[];
    expenses: Expense[];
    expensesLoaded?: boolean;
  }) => void
): () => void {
  let currentSettings: TripSettings | null = null;
  let currentParticipants: Participant[] = [];
  let currentPayments: Payment[] = [];
  let currentExpenses: Expense[] = [];
  let expensesLoaded = false;

  const triggerUpdate = () => {
    onData({
      settings: currentSettings,
      participants: currentParticipants,
      payments: currentPayments,
      expenses: currentExpenses,
      expensesLoaded,
    });
  };

  // 1. Settings Snapshot
  const unsubSettings = onSnapshot(
    doc(db, 'trip_settings', 'main'),
    (snap) => {
      if (snap.exists()) {
        currentSettings = snap.data() as TripSettings;
      }
      triggerUpdate();
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, 'trip_settings/main');
    }
  );

  // 2. Participants Snapshot
  const unsubParticipants = onSnapshot(
    collection(db, 'participants'),
    (snap) => {
      currentParticipants = snap.docs.map((d) => d.data() as Participant);
      triggerUpdate();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'participants');
    }
  );

  // 3. Payments Snapshot
  const unsubPayments = onSnapshot(
    collection(db, 'payments'),
    (snap) => {
      currentPayments = snap.docs.map((d) => d.data() as Payment);
      triggerUpdate();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'payments');
    }
  );

  // 4. Expenses Snapshot (Private for organizer)
  const unsubExpenses = onSnapshot(
    collection(db, 'expenses'),
    (snap) => {
      currentExpenses = snap.docs.map((d) => d.data() as Expense);
      expensesLoaded = true;
      triggerUpdate();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'expenses');
    }
  );

  return () => {
    unsubSettings();
    unsubParticipants();
    unsubPayments();
    unsubExpenses();
  };
}

// Save trip settings
export async function saveSettingsToFirestore(settings: TripSettings): Promise<void> {
  const path = 'trip_settings/main';
  try {
    await setDoc(doc(db, 'trip_settings', 'main'), settings, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Save participant
export async function saveParticipantToFirestore(participant: Participant): Promise<void> {
  const path = `participants/${participant.id}`;
  try {
    await setDoc(doc(db, 'participants', participant.id), participant);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Delete participant
export async function deleteParticipantFromFirestore(participantId: string): Promise<void> {
  const path = `participants/${participantId}`;
  try {
    await deleteDoc(doc(db, 'participants', participantId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Save payment
export async function savePaymentToFirestore(payment: Payment): Promise<void> {
  const path = `payments/${payment.id}`;
  try {
    await setDoc(doc(db, 'payments', payment.id), payment);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Delete payment
export async function deletePaymentFromFirestore(paymentId: string): Promise<void> {
  const path = `payments/${paymentId}`;
  try {
    await deleteDoc(doc(db, 'payments', paymentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Save expense
export async function saveExpenseToFirestore(expense: Expense): Promise<void> {
  const path = `expenses/${expense.id}`;
  try {
    await setDoc(doc(db, 'expenses', expense.id), expense);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// Delete expense
export async function deleteExpenseFromFirestore(expenseId: string): Promise<void> {
  const path = `expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'expenses', expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// Initialize Firestore with default sample data ONLY if the database is completely empty
export async function seedFirestoreIfEmpty(): Promise<boolean> {
  try {
    const settingsDoc = await getDocFromServer(doc(db, 'trip_settings', 'main'));
    if (!settingsDoc.exists()) {
      await setDoc(doc(db, 'trip_settings', 'main'), INITIAL_SETTINGS);

      const batch = writeBatch(db);
      for (const p of INITIAL_PARTICIPANTS) {
        batch.set(doc(db, 'participants', p.id), p);
      }
      for (const y of INITIAL_PAYMENTS) {
        batch.set(doc(db, 'payments', y.id), y);
      }
      for (const e of INITIAL_EXPENSES) {
        batch.set(doc(db, 'expenses', e.id), e);
      }
      await batch.commit();
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Could not auto-seed Firestore', err);
    return false;
  }
}

// Clear all data from Firestore
export async function clearFirestoreData(): Promise<void> {
  try {
    const partsSnap = await getDocs(collection(db, 'participants'));
    const paysSnap = await getDocs(collection(db, 'payments'));
    const expSnap = await getDocs(collection(db, 'expenses'));
    
    const batch = writeBatch(db);
    partsSnap.docs.forEach((d) => batch.delete(d.ref));
    paysSnap.docs.forEach((d) => batch.delete(d.ref));
    expSnap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'clearAll');
  }
}
