function login(){
    let name=document.getElementById("username").value;
    let email=document.getElementById("useremail").value;
    let password=document.getElementById("userpassword").value;

    let user=JSON.parse(localStorage.getItem("users")) || [];
    let fab=user.find(user=> user.email ===email && user.password ===password);
    }

     if(fab){
        localStorage.setItem("hello user",fab.username)
     }
     else{
        alert("invailed email or password")
     }

