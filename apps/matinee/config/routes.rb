Rails.application.routes.draw do
  root "screenings#index"
  resources :screenings, only: :show do
    resources :bookings, only: :create
  end
  resources :bookings, only: %i[index edit show update destroy] do
    member do
      post :reserve
      get :cancel
    end
  end
end
