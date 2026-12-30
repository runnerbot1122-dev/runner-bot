"use strict";
const command=require("../../utils/altareSupervisorCommands").createCommand("rollback","rollback");
module.exports={...command,name:["rollback","restoreversion"]};
