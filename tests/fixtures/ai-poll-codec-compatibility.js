"use strict";
const {installCandidateCodec}=require("../../src/utils/aiPollCodecCandidate");
module.exports={installTestCodec:baileys=>installCandidateCodec(baileys,{offline:true})};
