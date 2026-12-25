function register(){
    let name=document.getElementById("username").value;
let email=document.getElementById("useremail").value;
let password=document.getElementById("userpassword").value;
let confirm=document.getElementById("userconfirm").value;


if(!username || !email || !password || !confirm){
    alert("please fill fields");
    return;

}
if(password !==confirm){
    alert("pasword donot match");
    return;
}

let users=JSON.parse(localStorage.setItem("users")) || [];
 if(users.find(users.email ===email)){
    alert("user aladly exists")
    return;
 }
 users.push({username,email,password});
 localStorage.setItem("users",JSON.stringify(users));
 
 window.location.href="login.html"
}

