// F-208: hide dashboard amounts until tapped. Per device.
import {fmt} from './money';
const K='fb.privacy';
export const getPrivacy=()=>{try{return localStorage.getItem(K)==='1';}catch{return false;}};
export const setPrivacy=on=>{try{localStorage.setItem(K,on?'1':'0');}catch{}};
export const HIDDEN='Rs. •••';
export const moneyFor=hidden=>hidden?()=>HIDDEN:fmt;
