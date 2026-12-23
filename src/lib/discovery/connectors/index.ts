import { crossrefConnector } from './crossref';
import { githubConnector } from './github';
import { huggingFaceConnector } from './huggingface';
import { openAlexConnector } from './openalex';
import { productHuntConnector } from './producthunt';
import { stackExchangeConnector } from './stackexchange';
import type { DiscoveryConnector } from '../types';

export const ALL_DISCOVERY_CONNECTORS: DiscoveryConnector[] = [
  githubConnector,
  huggingFaceConnector,
  openAlexConnector,
  crossrefConnector,
  stackExchangeConnector,
  productHuntConnector,
];
