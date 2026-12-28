Rails.application.routes.draw do
  root "relay#week"
  get "on-air", to: "relay#on_air", as: :on_air
  resource :session, only: [:new, :create]
  resources :shifts, only: [:show], controller: :relay do
    resource :offer, only: [:new, :create], controller: :offer_desk
  end
  resources :offers, path: "cover", only: [:index, :show], controller: :offer_desk do
    post :claim, on: :member
    post :withdraw, on: :member
  end
end
