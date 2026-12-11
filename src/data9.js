// Phase 5a writes. Settings live on the household document; the rules already let either member update it (members list untouched).
import {doc,updateDoc} from 'firebase/firestore';
import {db} from './firebase';
import {cleanInsightSettings} from './phase5/insights';
export function saveInsightSettings(hid,x){const o=cleanInsightSettings(x);return Object.keys(o).length?updateDoc(doc(db,'households',hid),o):Promise.resolve();}
