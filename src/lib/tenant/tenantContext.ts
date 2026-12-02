import { createContext } from 'react';
import { buildTenant, type Tenant } from './tenant';
import { OWN_SITE_CONFIG } from './vvslab';

export const TenantContext = createContext<Tenant>(buildTenant('vvslab', OWN_SITE_CONFIG, true));
