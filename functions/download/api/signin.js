// POST /download/api/signin: see lib/cf/hosted-signin.mjs
import { hostedSignin } from '../../../lib/cf/hosted-signin.mjs';
export const onRequestPost = hostedSignin('svr');
