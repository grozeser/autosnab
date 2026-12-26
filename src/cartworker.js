import {basket} from './solve.js';

self.onmessage=({data:{requests,catalog}})=>{
  try {self.postMessage({plan:basket(requests,catalog)});}
  catch(error) {self.postMessage({error:error.message});}
};
