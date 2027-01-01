// 교회와 노회 이름을 견줄 때 쓰는 모양. 띄어쓰기, 괄호, '교회'·'노회' 를 뺍니다.
export const churchKey = (s) => String(s || '').replace(/대한예수교장[로노]회/, '').replace(/[([].*?[)\]]/g, '').replace(/[\s()[\]]/g, '').replace(/교회$/, '');
export const presbyteryKey = (s) => String(s || '').replace(/[([].*?[)\]]/g, '').replace(/\s/g, '').replace(/노회$/, '');
