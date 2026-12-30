import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { signedIn } from '../lib/review-auth.mjs';
import './globals.css';
import './credit-balance-bar.css';
import ReferenceBudgetControl from './reference-budget-control';
import ReferenceBridge from './reference-bridge';
import CreditBalanceBar from './credit-balance-bar';
export const metadata={title:'Synthetic Review Lab',description:'Synthetic review fixtures for QA and modeling'};
export default async function Layout({children}){
  if (!signedIn(await headers())) redirect('/login');
  return <html lang="en"><body><ReferenceBudgetControl/><ReferenceBridge/><CreditBalanceBar/>{children}</body></html>}
