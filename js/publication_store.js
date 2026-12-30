import { db } from './firebase_config.js';
import { getAdminToken } from './admin_auth.js';
import * as api from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
import { createPublicationService } from './publication_service.js';
import { createShelfStore } from './catalogue.js';
import {lotStore} from './green_lots.js';
export const publicationStore = createPublicationService({
    db, api,
    authenticate: async () => { await getAdminToken(); return 'coffee-site-admin'; }
});
publicationStore.shelf = createShelfStore({db,api,authenticate:getAdminToken});
publicationStore.lots=lotStore({db,api,authenticate:getAdminToken});
