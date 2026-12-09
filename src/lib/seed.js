// Section 16 seed. type: spending|fixed|debt|fund. Integer LKR.
export const SEED=[
 {id:'fixed',name:'Fixed expenses',type:'fixed',planned:15875,subs:[]},
 {id:'transport',name:'Transport',type:'spending',planned:9000,subs:[{id:'t-reg',name:'Regular public transport',planned:4600},{id:'t-irr',name:'Irregular trips and taxis',planned:3000},{id:'t-buf',name:'Buffer',planned:1400}]},
 {id:'essentials',name:'Monthly essentials',type:'spending',planned:36000,subs:[{id:'e-groc',name:'Groceries and household items',planned:33000},{id:'e-buf',name:'Buffer',planned:3000}]},
 {id:'food',name:'Food (eating out & snacks)',type:'spending',planned:15000,subs:[{id:'f-out',name:'Eating out',planned:0},{id:'f-snk',name:'Snacks',planned:0}]},
 {id:'misc',name:'Miscellaneous',type:'spending',planned:4000,subs:[{id:'m-gift',name:'Gifts',planned:0},{id:'m-pers',name:'Personal',planned:0},{id:'m-oth',name:'Other',planned:0}]},
 {id:'debt',name:'Debt repayment',type:'debt',planned:15000,subs:[]},
 {id:'savings',name:'Savings',type:'fund',planned:12000,subs:[{id:'s-emg',name:'Emergency & medical reserve',planned:0},{id:'s-ann',name:'Annual & irregular expenses',planned:0},{id:'s-gen',name:'General',planned:0}]},
 {id:'housing',name:'Housing construction',type:'fund',planned:20000,subs:[]},
 {id:'bike',name:'Bike purchase fund',type:'fund',planned:25125,subs:[]},
];
export const INCOME_EXPECTED=152000;
export const METHODS=['Cash','Card','Bank transfer','Online payment'];
