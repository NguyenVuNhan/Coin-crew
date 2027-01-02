import { lazy, Suspense, type ReactNode } from 'react';
import { Routes, Route, Navigate, Outlet, useLocation, useParams } from 'react-router';
import { useMe, usePersonalArea } from '@cc/web-data-access/hooks';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Landing } from './screens/Landing';
import { MainScreen } from './screens/SpendingBook';
import { Groups } from '@cc/web-groups/screens/Groups';
import { MyActivity } from './screens/MyActivity';
import { PersonScreen } from '@cc/web-groups/screens/PersonScreen';
import { RequestPage } from '@cc/web-groups/screens/RequestPage';
import { CreateTrip } from '@cc/web-groups/screens/CreateTrip';
import { AddRoute } from '@cc/web-groups/screens/AddRoute';
import { Privacy } from './screens/Privacy';
import { Join, OldExpenseLink } from '@cc/web-groups/screens/Join';
import { TripRoute } from '@cc/web-groups/screens/TripRoute';
import { WhoAreYou } from '@cc/web-groups/screens/WhoAreYou';
import { People } from '@cc/web-groups/screens/People';
import { Activity } from '@cc/web-groups/screens/Activity';
import { PayScreen } from '@cc/web-groups/screens/PayScreen';
import { OweScreen } from '@cc/web-groups/screens/OweScreen';
import { ExpensePay } from '@cc/web-groups/screens/ExpensePay';
import { BankDetails } from '@cc/web-groups/screens/BankDetails';
import { GuestBank } from '@cc/web-groups/screens/GuestBank';
import { NotFound } from './screens/NotFound';
import { AuthNotice } from './components/AuthNotice';
import { ConsentSheet } from './components/ConsentSheet';
import { UndoSnackbarHost } from '@cc/web-shared/components/UndoSnackbarHost';
import { ThemeController } from './components/ThemeController';
import { GroupThemeScope } from '@cc/web-groups/lib/groupTheme';
import { GuestGate } from '@cc/web-groups/components/GuestGate';

/** The entry sheet that budgets and reports show: feature libraries get it from here, never import it. */
const loadEntryDetail = () => import('./screens/TransactionDetail').then((module) => module.TransactionDetailContent);

const PeopleOwed = lazy(() => import('@cc/web-groups/screens/PeopleOwed').then((module) => ({ default: module.PeopleOwed })));
const WalletsScreen = lazy(() => import('./screens/WalletsScreen').then((module) => ({ default: module.WalletsScreen })));
const WalletScreen = lazy(() => import('./screens/WalletScreen').then((module) => ({ default: module.WalletScreen })));
const TransactionsScreen = lazy(() => import('./screens/TransactionsScreen').then((module) => ({ default: module.TransactionsScreen })));
const AssetsScreen = lazy(() => import('./screens/AssetsScreen').then((module) => ({ default: module.AssetsScreen })));
const TagsScreen = lazy(() => import('./screens/TagsScreen').then((module) => ({ default: module.TagsScreen })));
const EventsScreen = lazy(() => import('@cc/web-events/screens/EventsScreen').then((module) => ({ default: module.EventsScreen })));
const RecurringScreen = lazy(() => import('./screens/RecurringScreen').then((module) => ({ default: module.RecurringScreen })));
const CaptureKeysScreen = lazy(() => import('@cc/web-capture/screens/CaptureKeysScreen').then((module) => ({ default: module.CaptureKeysScreen })));
const LoanScreen = lazy(() => import('@cc/web-loans/screens/LoanScreen').then((module) => ({ default: module.LoanScreen })));
const CrewAwards = lazy(() => import('@cc/web-groups/screens/CrewAwards').then((module) => ({ default: module.CrewAwards })));

const EntryPage = lazy(() => import('./screens/EntryPage').then((module) => ({ default: module.EntryPage })));
const TransactionDetail = lazy(() => import('./screens/TransactionDetail').then((module) => ({ default: module.TransactionDetail })));
const CategoriesScreen = lazy(() => import('./screens/CategoriesScreen').then((module) => ({ default: module.CategoriesScreen })));
const BudgetsScreen = lazy(() => import('@cc/web-budgets/screens/BudgetsScreen').then((module) => ({ default: module.BudgetsScreen })));
const AndroidSetupScreen = lazy(() => import('@cc/web-capture/screens/AndroidSetupScreen').then((module) => ({ default: module.AndroidSetupScreen })));
const IphoneSetupScreen = lazy(() => import('@cc/web-capture/screens/IphoneSetupScreen').then((module) => ({ default: module.IphoneSetupScreen })));
const InboxScreen = lazy(() => import('@cc/web-capture/screens/InboxScreen').then((module) => ({ default: module.InboxScreen })));
const LoanFormScreen = lazy(() => import('@cc/web-loans/screens/LoanFormScreen').then((module) => ({ default: module.LoanFormScreen })));
const AllocConfirmScreen = lazy(() => import('@cc/web-allocation/screens/AllocConfirmScreen').then((module) => ({ default: module.AllocConfirmScreen })));
const AllocPlansScreen = lazy(() => import('@cc/web-allocation/screens/AllocPlansScreen').then((module) => ({ default: module.AllocPlansScreen })));
const AllocSuggestScreen = lazy(() => import('@cc/web-allocation/screens/AllocSuggestScreen').then((module) => ({ default: module.AllocSuggestScreen })));
const ReportsScreen = lazy(async () => {
  const [{ ReportsScreen: Reports }, { DistributionTab }] = await Promise.all([
    import('@cc/web-reports/screens/ReportsScreen'),
    import('@cc/web-allocation/components/DistributionTab'),
  ]);
  return { default: () => <Reports allocation={<DistributionTab />} /> };
});
const ReportCategoryScreen = lazy(async () => {
  const [{ ReportCategoryScreen: ReportCategory }, EntryDetail] = await Promise.all([import('@cc/web-reports/screens/ReportCategoryScreen'), loadEntryDetail()]);
  return { default: () => <ReportCategory EntryDetail={EntryDetail} /> };
});
const ExpenseForm = lazy(() => import('@cc/web-groups/screens/ExpenseForm').then((module) => ({ default: module.ExpenseForm })));
const Settings = lazy(() => import('@cc/web-groups/screens/Settings').then((module) => ({ default: module.Settings })));
const BudgetDetailScreen = lazy(async () => {
  const [{ BudgetDetailScreen: BudgetDetail }, EntryDetail] = await Promise.all([import('@cc/web-budgets/screens/BudgetDetailScreen'), loadEntryDetail()]);
  return { default: () => <BudgetDetail EntryDetail={EntryDetail} /> };
});
const EventDetailScreen = lazy(() => import('@cc/web-events/screens/EventDetailScreen').then((module) => ({ default: module.EventDetailScreen })));
const RuleDetailScreen = lazy(() => import('./screens/RuleDetailScreen').then((module) => ({ default: module.RuleDetailScreen })));
const ImportHubScreen = lazy(() => import('@cc/web-capture/screens/ImportHubScreen'));
const ImportScreen = lazy(() => import('@cc/web-capture/screens/ImportScreen'));
const PictureImportScreen = lazy(() => import('@cc/web-capture/screens/PictureImportScreen'));
const ToUpdateScreen = lazy(() => import('@cc/web-capture/screens/ToUpdateScreen'));

function TripsRoute() {
  const { search } = useLocation();
  const personalArea = usePersonalArea();
  const params = new URLSearchParams(search);
  if (params.has('mergeReview') || params.get('tab') === 'groups') {
    return <Navigate to={{ pathname: '/groups', search }} replace />;
  }
  return <MainScreen book={personalArea} />;
}

function PersonalRoute({ children }: { children: ReactNode }) {
  const personalArea = usePersonalArea();
  const me = useMe();
  // On a phone with no remembered setting, wait for the server's answer before sending anyone away.
  if (!personalArea && me.isPending) return null;
  return personalArea ? <>{children}</> : <Navigate to="/trips" replace />;
}

function LegacyGroupRedirect() {
  const { token = '', '*': splat } = useParams<{ token: string; '*': string }>();
  const { search, hash } = useLocation();
  const rest = splat ? `/${splat}` : '';
  return <Navigate to={{ pathname: `/j/${token}${rest}`, search, hash }} replace />;
}

/** A trip's pages, mounted under `/t/:tripId` (members) and `/j/:token` (guests and view-only links). */
const tripPages = (
  <>
    <Route index element={<TripRoute />} />
    <Route path="who" element={<WhoAreYou />} />
    <Route path="expenses/new" element={<ExpenseForm />} />
    <Route path="expenses/:expenseId/edit" element={<ExpenseForm />} />
    <Route path="fund/:incomeId/edit" element={<ExpenseForm />} />
    <Route path="expenses/:expenseId/pay" element={<ExpensePay />} />
    <Route path="expenses/:expenseId" element={<TripRoute />} />
    <Route path="payments/:paymentId" element={<TripRoute />} />
    <Route path="fund/:incomeId" element={<TripRoute />} />
    <Route path="approvals" element={<TripRoute />} />
    <Route path="ratings" element={<TripRoute />} />
    <Route path="awards" element={<CrewAwards />} />
    <Route path="owe" element={<OweScreen />} />
    <Route path="pay/:toId" element={<PayScreen />} />
    <Route path="bank" element={<BankDetails />} />
    <Route path="people" element={<People />} />
    <Route path="people/:pid/bank" element={<GuestBank />} />
    <Route path="activity" element={<Activity />} />
    <Route path="settings" element={<Settings />} />
  </>
);

export function App() {
  return (
    <>
      <AuthNotice />
      <ConsentSheet />
      <ThemeController />
      <UndoSnackbarHost />
    <Suspense fallback={<div className="mx-auto max-w-[480px] p-4"><SkeletonList rows={4} /></div>}>
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/trips" element={<TripsRoute />} />
      <Route path="/groups" element={<Groups />} />
      <Route path="/activity" element={<MyActivity />} />
      <Route path="/trips/new" element={<CreateTrip />} />
      <Route path="/add" element={<AddRoute />} />
      <Route path="/people" element={<PersonalRoute><PeopleOwed /></PersonalRoute>} />
      <Route path="/wallets" element={<PersonalRoute><WalletsScreen /></PersonalRoute>} />
      <Route path="/wallets/:id" element={<PersonalRoute><WalletScreen /></PersonalRoute>} />
      <Route path="/transactions" element={<PersonalRoute><TransactionsScreen /></PersonalRoute>} />
      <Route path="/entries/new" element={<PersonalRoute><EntryPage /></PersonalRoute>} />
      <Route path="/entries/:id" element={<PersonalRoute><TransactionDetail /></PersonalRoute>} />
      <Route path="/entries/:id/edit" element={<PersonalRoute><EntryPage /></PersonalRoute>} />
      <Route path="/personal/categories" element={<PersonalRoute><CategoriesScreen /></PersonalRoute>} />
      <Route path="/personal/assets" element={<PersonalRoute><AssetsScreen /></PersonalRoute>} />
      <Route path="/personal/tags" element={<PersonalRoute><TagsScreen /></PersonalRoute>} />
      <Route path="/reports" element={<PersonalRoute><ReportsScreen /></PersonalRoute>} />
      <Route path="/reports/category/:categoryId" element={<PersonalRoute><ReportCategoryScreen /></PersonalRoute>} />
      <Route path="/budgets" element={<PersonalRoute><BudgetsScreen /></PersonalRoute>} />
      <Route path="/budgets/:id" element={<PersonalRoute><BudgetDetailScreen /></PersonalRoute>} />
      <Route path="/events" element={<PersonalRoute><EventsScreen /></PersonalRoute>} />
      <Route path="/events/:id" element={<PersonalRoute><EventDetailScreen /></PersonalRoute>} />

      <Route path="/inbox" element={<PersonalRoute><InboxScreen /></PersonalRoute>} />
      <Route path="/import" element={<PersonalRoute><ImportHubScreen /></PersonalRoute>} />
      {/* One route for both addresses, so the pictures held in memory stay when the check gets its id. */}
      <Route path="/import/pictures/:id?" element={<PersonalRoute><PictureImportScreen /></PersonalRoute>} />
      <Route path="/import/to-update" element={<PersonalRoute><ToUpdateScreen /></PersonalRoute>} />
      <Route path="/inbox/import" element={<PersonalRoute><ImportScreen /></PersonalRoute>} />
      <Route path="/settings/capture" element={<PersonalRoute><CaptureKeysScreen /></PersonalRoute>} />
      <Route path="/settings/capture/android" element={<PersonalRoute><AndroidSetupScreen /></PersonalRoute>} />
      <Route path="/settings/capture/iphone" element={<PersonalRoute><IphoneSetupScreen /></PersonalRoute>} />
      <Route path="/recurring" element={<PersonalRoute><RecurringScreen /></PersonalRoute>} />
      <Route path="/recurring/:id" element={<PersonalRoute><RuleDetailScreen /></PersonalRoute>} />
      <Route path="/recurring/:id/edit" element={<PersonalRoute><EntryPage /></PersonalRoute>} />
      <Route path="/allocation/suggest" element={<PersonalRoute><AllocSuggestScreen /></PersonalRoute>} />
      <Route path="/allocation/plans" element={<PersonalRoute><AllocPlansScreen /></PersonalRoute>} />
      <Route path="/allocation/confirm/:groupKey" element={<PersonalRoute><AllocConfirmScreen /></PersonalRoute>} />
      <Route path="/loans/new" element={<PersonalRoute><LoanFormScreen /></PersonalRoute>} />
      <Route path="/loans/plans" element={<PersonalRoute><Navigate to="/recurring" replace /></PersonalRoute>} />
      <Route path="/loans/funds/:walletId" element={<PersonalRoute><Navigate to="/recurring" replace /></PersonalRoute>} />
      <Route path="/loans/:id" element={<PersonalRoute><LoanScreen /></PersonalRoute>} />
      <Route path="/loans/:id/edit" element={<PersonalRoute><LoanFormScreen /></PersonalRoute>} />
      <Route path="/people/:key" element={<PersonScreen />} />
      <Route path="/people/in/:tripId/:pid" element={<PersonScreen />} />
      <Route path="/r/:token" element={<RequestPage />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/me/bank" element={<BankDetails />} />
      <Route
        path="/t/:tripId"
        element={
          <GroupThemeScope>
            <GuestGate>
              <Outlet />
            </GuestGate>
          </GroupThemeScope>
        }
      >
        {tripPages}
      </Route>
      <Route path="/j/:token" element={<Join />}>
        {tripPages}
        <Route path="e/:expenseId" element={<OldExpenseLink />} />
      </Route>
      <Route path="/g/:token/*" element={<LegacyGroupRedirect />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
    </>
  );
}
