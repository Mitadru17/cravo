import illustrations from "../../api/cravo/data/recipe-illustrations.json";

const illustratedKeys = new Set(Object.keys(illustrations));
const illustrationLabel = "Serving illustration";

export function recipeIllustrationLabel(src?: string | null) {
  const key = src?.match(/^\/food\/([a-z0-9-]+)\.webp$/)?.[1];
  return key && illustratedKeys.has(key) ? illustrationLabel : null;
}

const categories: Record<string,string> = {
  grains:"rice", pulses:"lentils", fruit:"apple", dairy:"milk", eggs:"egg",
  meat:"chicken-breast", fish:"fdc-175119", oils:"mustard-oil", spices:"cumin",
  vegetables:"carrot", drinks:"black-tea", seafood:"fdc-175119", prepared:"cooked-rice",
};
const ingredientsByName: [RegExp,string][] = [
  [/\bmozzarella\b/i,"mozzarella"], [/\bcheddar\b/i,"cheddar"], [/\bcream cheese\b/i,"cream-cheese"],
  [/\b(?:oranges?|navel orange)\b/i,"orange"], [/\b(?:mangoes?|mangos?)\b/i,"mango"],
  [/\bguavas?\b/i,"guava"], [/\b(?:strawberry|strawberries)\b/i,"strawberry"], [/\bmushrooms?\b/i,"mushroom"],
  [/\bpoppy seeds?\b/i,"poppy-seeds"], [/\b(?:almonds?|badam)\b(?! milk)/i,"almond"],
  [/\byellow (?:bell peppers?|capsicums?)\b/i,"yellow-bell-pepper"],
  [/\b(?:beetroot|beets?)\b/i,"beet"], [/\b(?:brinjal|aubergine|eggplant)\b/i,"brinjal"],
  [/\b(?:bottle gourd|lauki|dudhi)\b/i,"bottle-gourd"], [/\b(?:bitter gourd|karela)\b/i,"fdc-168393"],
  [/\b(?:dates|khajoor)\b/i,"dates"], [/\b(?:tamarind|imli)\b/i,"tamarind"],
  [/\b(?:sorghum|jowar)\b/i,"sorghum"], [/\b(?:lamb|mutton)\b/i,"lamb"],
  [/\b(?:chicken|poultry)\b/i,"chicken-breast"], [/\bbeef\b/i,"beef"], [/\bpork\b/i,"pork"],
  [/\b(?:roasted peanuts|groundnuts|peanuts)\b/i,"peanuts"], [/\b(?:corn|maize)\b/i,"corn"],
  [/\b(?:salt|sodium chloride)\b/i,"salt"], [/\b(?:sugar|sucrose)\b/i,"sugar"],
  [/\b(?:curry leaves)\b/i,"curry-leaves"], [/\b(?:chilli|chili|mirch)\b/i,"chilli"],
  [/\b(?:sesame oil|olive oil|refined oil|vegetable oil)\b/i,"oil"], [/\bghee\b/i,"ghee"],
  [/\b(?:cloves)\b/i,"fdc-171321"], [/\b(?:fennel|saunf)\b/i,"fdc-171323"],
  [/\b(?:black pepper|peppercorn)\b/i,"black-pepper"], [/\b(?:cardamom|elaichi)\b/i,"cardamom"],
  [/\b(?:paneer)\b/i,"paneer"], [/\b(?:curd|dahi|yogurt)\b/i,"curd"],
  [/\b(?:oat milk)\b/i,"oat-milk"], [/\b(?:soy milk|soya milk)\b/i,"soy-milk"],
  [/\b(?:almond milk)\b/i,"almond-milk"], [/\bcoconut milk\b/i,"coconut-milk"], [/\bmilk\b/i,"milk"],
  [/\b(?:atta|whole wheat flour|wheat atta)\b/i,"atta"],
  [/\b(?:besan|gram flour|chickpea flour)\b/i,"besan"], [/\b(?:maida|refined wheat flour)\b/i,"maida"],
  [/\b(?:mackerel)\b/i,"fdc-175119"], [/\b(?:moong|mung beans?)\b/i,"dry-moong"],
  [/\b(?:urad|black gram)\b/i,"fdc-174259"], [/\b(?:mothbeans|moth beans|matki)\b/i,"fdc-172425"],
  [/\b(?:ra[jg]ma|kidney beans?)\b/i,"rajma"],
  [/\b(?:basmati)\b/i,"basmati-rice"], [/\b(?:white rice|cooked rice|rice grain|rice)\b/i,"rice"],
  [/\b(?:potato(?:es)?|aloo)\b/i,"raw-potato"], [/\b(?:chickpeas?|chana|garbanzo)\b/i,"chickpeas"],
  [/\b(?:bhindi|okra)\b/i,"okra"], [/\b(?:palak|spinach)\b/i,"spinach"], [/\b(?:egg|eggs)\b/i,"egg"],
  [/\b(?:pepper.*bell|bell pepper|capsicum)\b/i,"fdc-170427"],
  [/\b(?:tomato|tomatoes|tamatar)\b/i,"tomato"], [/\b(?:banana|bananas)\b/i,"banana"],
  [/\b(?:apple|apples)\b/i,"apple"], [/\b(?:bread|toast)\b/i,"bread"], [/\boats?\b/i,"oats"],
  [/\b(?:cabbage)\b/i,"cabbage"], [/\b(?:cucumber|cucumbers)\b/i,"cucumber"],
  [/\b(?:onion|onions)\b/i,"onion"], [/\b(?:carrot|carrots)\b/i,"carrot"],
  [/\b(?:cauliflower|gobi)\b/i,"cauliflower"], [/\b(?:green peas|garden peas)\b/i,"peas"],
  [/\b(?:tofu)\b/i,"tofu"], [/\b(?:soya chunks|soy chunks)\b/i,"soya-chunks"],
  [/\b(?:ginger)\b/i,"ginger"], [/\b(?:garlic)\b/i,"garlic"], [/\b(?:lemon|lemons)\b/i,"lemon"],
  [/\b(?:jaggery|gur)\b/i,"jaggery"], [/\b(?:turmeric|haldi)\b/i,"turmeric"], [/\b(?:cumin|jeera)\b/i,"cumin"],
  [/\b(?:black tea)\b/i,"black-tea"], [/\b(?:coffee)\b/i,"coffee"],
];
const dishes: [RegExp,string][] = [
  [/\b(?:chaas|chhach+h?|chhaach+h?|spiced buttermilk|masala buttermilk)\b/i,"masala-chaas"],
  [/\b(?:veg|vegetable|vegetarian)\b.*\bbiryani\b/i,"vegetable-biryani"],
  [/\bpaneer\b.*\b(?:biryani|biriyani)\b/i,"vegetable-biryani"],
  [/\b(?:chicken|dum)\b.*\b(?:biryani|biriyani|briyani)\b/i,"chicken-biryani"],
  [/\b(?:biryani|biriyani|briyani)\b/i,"hyderabadi-biryani"],
  [/\b(?:neer dosa|neer dose)\b/i,"neer-dosa"], [/\b(?:dosa|dosai)\b/i,"plain-dosa"],
  [/\b(?:idli|idly)\b/i,"idli"], [/\b(?:appam)\b/i,"appam"],
  [/\b(?:poha|chivda)\b/i,"kanda-poha"], [/\bupma\b/i,"semolina-vegetable-upma"],
  [/\b(?:parotta|paratha|parantha)\b/i,"kerala-parotta"], [/\b(?:roti|rotti|thepla)\b/i,"akki-rotti"],
  [/\b(?:payesh|kheer)\b/i,"payesh"], [/\b(?:curd|yogurt)\b.*\b(?:bowl|fruit)\b/i,"apple-curd-bowl"],
  [/\b(?:pulao|pilaf)\b/i,"pea-cumin-pulao"], [/\b(?:chicken fried rice)\b/i,"chicken-fried-rice"], [/\b(?:vegetable|veg)\s+fried rice\b/i,"vegetable-biryani"],
  [/\b(?:noodles|thukpa)\b/i,"thukpa"], [/\b(?:rasam)\b/i,"tomato-rasam"],
  [/\b(?:gobi|cauliflower)\b/i,"aloo-gobi"], [/\b(?:matar paneer)\b/i,"matar-paneer"],
  [/\b(?:paneer bhurji|paneer scramble)\b/i,"paneer-bhurji"], [/\bpaneer\b/i,"kadai-paneer"],
  [/\b(?:chicken curry|chicken gravy|chicken masala)\b/i,"butter-chicken"],
  [/\b(?:fish curry|fish gravy)\b/i,"machher-jhol"], [/\b(?:prawn|shrimp)\b/i,"goan-prawn-curry"],
  [/\b(?:chole|channa masala|chana masala)\b/i,"chana-masala"], [/\b(?:rajma)\b/i,"rajma-rice-bowl"],
  [/\b(?:aloo|potato)\b/i,"jeera-aloo"],
  [/\b(?:oats|porridge)\b/i,"banana-kettle-oats"],
  [/\b(?:khichdi|kichdi)\b/i,"carrot-masoor-khichdi"], [/\b(?:curd rice|yogurt rice)\b/i,"cucumber-curd-rice"],
  [/\b(?:chaat|salad)\b/i,"lemon-chana-chaat"],
  [/\b(?:dal|lentils)\b/i,"masoor-dal-and-rice"],
];

export function foodPhoto(name: string, category?: string | null, ingredient = false) {
  if (ingredient) {
    const key = ingredientsByName.find(([pattern]) => pattern.test(name))?.[1];
    if (key) return {src:"/ingredients/" + key + ".webp", label:"Ingredient reference photo"};
    if (category && categories[category]) return {src:"/ingredients/" + categories[category] + ".webp", label:"Category photo"};
  }
  const normalized = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!ingredient && illustratedKeys.has(normalized)) return {src:"/food/" + normalized + ".webp", label:illustrationLabel};
  const dish = ingredient ? null : dishes.find(([pattern]) => pattern.test(name))?.[1];
  return {src:"/food/" + (dish ?? (ingredient ? "lemon-chana-chaat" : "thali")) + ".webp",
    label:ingredient ? "Food category photo" : dish ? "Similar dish reference" : "Dish category photo"};
}
