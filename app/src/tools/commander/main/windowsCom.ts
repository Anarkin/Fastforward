import koffi from 'koffi';
import { comIn } from './windowsComIn';

export { guid, succeeded, type Pointer } from './windowsComIn';

export const { comMethod, release, inApartment } = comIn(koffi);
