import React from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AppProvider, useApp } from './contexts/AppContext';
import { AiCouncilModule } from './modules/AiCouncilModule';
import { AutoPaperTradingModule } from './modules/AutoPaperTradingModule';
import { BacktestingModule } from './modules/BacktestingModule';
import { DashboardModule } from './modules/DashboardModule';
import { DataConnectionsModule } from './modules/DataConnectionsModule';
import { FuturesAnalysisModule } from './modules/FuturesAnalysisModule';
import { HistoricalDataModule } from './modules/HistoricalDataModule';
import { IndexAnalysisModule } from './modules/IndexAnalysisModule';
import { IndividualOptionsModule } from './modules/IndividualOptionsModule';
import { LearningAnalysisModule } from './modules/LearningAnalysisModule';
import { ManualPaperTradingModule } from './modules/ManualPaperTradingModule';
import { MarketNewsModule } from './modules/MarketNewsModule';
import { MarketScannerModule } from './modules/MarketScannerModule';
import { OptionsChainModule } from './modules/OptionsChainModule';
import { SettingsModule } from './modules/SettingsModule';
import { StrategyModule } from './modules/StrategyModule';
import { SystemAuditModule } from './modules/SystemAuditModule';
import { TradeAnalyticsModule } from './modules/TradeAnalyticsModule';

function ActiveModuleRouter() {
  const { activeModule } = useApp();

  switch (activeModule) {
    case 'dashboard':
      return <DashboardModule />;
    case 'scanner':
      return <MarketScannerModule />;
    case 'index-analysis':
      return <IndexAnalysisModule />;
    case 'futures-analysis':
      return <FuturesAnalysisModule />;
    case 'options-chain':
      return <OptionsChainModule />;
    case 'individual-options':
      return <IndividualOptionsModule />;
    case 'strategy':
      return <StrategyModule />;
    case 'ai-council':
      return <AiCouncilModule />;
    case 'manual-paper-trading':
      return <ManualPaperTradingModule />;
    case 'auto-paper-trading':
      return <AutoPaperTradingModule />;
    case 'backtesting':
      return <BacktestingModule />;
    case 'trade-analytics':
      return <TradeAnalyticsModule />;
    case 'market-news':
      return <MarketNewsModule />;
    case 'learning-analysis':
      return <LearningAnalysisModule />;
    case 'system-audit':
      return <SystemAuditModule />;
    case 'historical-data':
      return <HistoricalDataModule />;
    case 'data-connections':
      return <DataConnectionsModule />;
    case 'settings':
      return <SettingsModule />;
    default:
      return <DashboardModule />;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Layout>
          <ActiveModuleRouter />
        </Layout>
      </AppProvider>
    </ErrorBoundary>
  );
}
